/** Admin-website queries over the shared `users` collection (lists, counts, people lookups). */
import mongoose, { type PipelineStage, type Types } from "mongoose";
import { aggregatePage, searchMatch, searchStage } from "../../../../shared/db/index.js";
import { UserModel, type IUser } from "../models/user.model.js";
import type { UserListQuery } from "../validator/admin.validator.js";

type ListRow = Pick<IUser, "_id" | "name" | "email" | "status" | "createdAt" | "lastLoginAt" | "mustChangePassword" | "disability"> & { warnings: number };
type AdminRow = Pick<IUser, "_id" | "name" | "email" | "adminRole" | "permissions" | "status" | "lastLoginAt" | "suspensionReason" | "createdAt">;

export const makeAdminRepository = () => {
  const listUsers = (query: UserListQuery) => {
    const filter: PipelineStage[] = [{ $match: { role: query.role, ...(query.status ? { status: query.status } : {}) } }];
    const search = searchStage(query.q, query.role === "teacher" ? ["name", "email", "teacherApplication.institution"] : ["name", "email"]);
    if (search) filter.push(search);
    return aggregatePage<ListRow>(UserModel, {
      filter,
      sort: { createdAt: -1, _id: -1 },
      page: query.page,
      perRow: [
        {
          $project: {
            name: 1,
            email: 1,
            status: 1,
            createdAt: 1,
            lastLoginAt: 1,
            mustChangePassword: 1,
            disability: 1,
            warnings: { $size: { $ifNull: ["$warnings", []] } },
          },
        },
      ],
    });
  };

  const findManaged = (id: string) => UserModel.findOne({ _id: id, role: { $in: ["student", "teacher"] } }).exec();
  const findManagedLean = (id: string) => UserModel.findOne({ _id: id, role: { $in: ["student", "teacher"] } }).lean<IUser & Record<string, any>>().exec();
  const findAdmin = (id: string) => UserModel.findOne({ _id: id, role: "admin" }).exec();
  const emailTaken = async (email: string, exceptId?: Types.ObjectId | string) =>
    Boolean(await UserModel.exists({ email, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }));
  const create = (doc: Record<string, unknown>) => UserModel.create(doc);

  const listAdmins = (query: { q: string; page: number }) => {
    const filter: PipelineStage[] = [{ $match: { role: "admin" } }, { $addFields: { superFirst: { $cond: [{ $eq: ["$adminRole", "super"] }, 0, 1] } } }];
    const search = searchStage(query.q, ["name", "email"]);
    if (search) filter.push(search);
    return aggregatePage<AdminRow>(UserModel, {
      filter,
      sort: { superFirst: 1, createdAt: 1, _id: 1 },
      page: query.page,
      perRow: [{ $project: { name: 1, email: 1, adminRole: 1, permissions: 1, status: 1, lastLoginAt: 1, suspensionReason: 1, createdAt: 1 } }],
    });
  };

  /** People for the activity log (names, roles). */
  const peopleByIds = (ids: string[]) =>
    UserModel.find({ _id: { $in: ids.filter((id) => mongoose.isValidObjectId(id)) } })
      .select("name email role adminRole")
      .lean<Pick<IUser, "_id" | "name" | "email" | "role" | "adminRole">[]>()
      .exec();

  /** Ids for the activity log's who / search filters (at most 5,000 people). */
  const idsMatching = async (filter: { role?: string; q?: string }) => {
    const match: Record<string, unknown> = { ...(filter.role ? { role: filter.role } : {}), ...(searchMatch(filter.q, ["name", "email"]) ?? {}) };
    const rows = await UserModel.find(match).select("_id").limit(5000).lean<{ _id: Types.ObjectId }[]>().exec();
    return rows.map((r) => String(r._id));
  };

  /** Counts for the overview, one aggregation. */
  const counts = async () => {
    const [row] = await UserModel.aggregate<{ byRole: { _id: { role: string; status: string }; n: number }[]; newThisWeek: { n: number }[]; firstPassword: { n: number }[] }>([
      {
        $facet: {
          byRole: [{ $group: { _id: { role: "$role", status: "$status" }, n: { $sum: 1 } } }],
          newThisWeek: [{ $match: { createdAt: { $gte: new Date(Date.now() - 7 * 86_400_000) }, role: { $in: ["student", "teacher"] } } }, { $count: "n" }],
          firstPassword: [{ $match: { mustChangePassword: true } }, { $count: "n" }],
        },
      },
    ]);
    const get = (role: string, status?: string) =>
      (row?.byRole ?? []).filter((r) => r._id.role === role && (!status || r._id.status === status)).reduce((sum, r) => sum + r.n, 0);
    return {
      students: get("student", "active"),
      teachers: get("teacher", "active"),
      admins: get("admin", "active"),
      suspended: get("student", "suspended") + get("teacher", "suspended"),
      waitingTeachers: get("teacher", "onboarding"),
      newThisWeek: row?.newThisWeek[0]?.n ?? 0,
      notSignedInYet: row?.firstPassword[0]?.n ?? 0,
    };
  };

  /** Learners per learning need (a student can have several). */
  const learningNeeds = () =>
    UserModel.aggregate<{ _id: string; n: number }>([
      { $match: { role: "student", status: "active" } },
      { $unwind: { path: "$disability", preserveNullAndEmptyArrays: true } },
      { $group: { _id: { $ifNull: ["$disability", "none"] }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
    ]);

  // ---- for the courses module (HunarHubApp keeps saved courses on the user: a deleted course is cleared from them) ----
  const activeStudentByEmail = (email: string) =>
    UserModel.findOne({ email: email.toLowerCase(), role: "student", status: "active" }).select("name").lean<Pick<IUser, "_id" | "name">>().exec();
  const unsaveEverywhere = async (courseId: string) => {
    const id = new mongoose.Types.ObjectId(courseId);
    await UserModel.updateMany({ savedCourses: id }, { $pull: { savedCourses: id } }).exec();
  };

  const deleteUser = (id: Types.ObjectId) => UserModel.deleteOne({ _id: id, role: { $in: ["student", "teacher"] } }).exec();

  const activeIdsByRoles = async (roles: ("student" | "teacher")[]): Promise<string[]> => {
    const rows = await UserModel.find({ role: { $in: roles }, status: { $in: ["active", "onboarding"] } }).distinct("_id");
    return rows.map((r) => String(r));
  };

  return Object.freeze({ deleteUser, listUsers, findManaged, findManagedLean, findAdmin, emailTaken, create, listAdmins, peopleByIds, idsMatching, counts, learningNeeds, activeStudentByEmail, unsaveEverywhere, activeIdsByRoles });
};

export const adminRepository = makeAdminRepository();
