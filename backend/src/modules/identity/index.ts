import type { Request, Router } from "express";
import type { AuthContext } from "../../shared/http/index.js";
import { makeIdentityRoutes } from "./internal/http/routes.js";
import { registerIdentityOpenApi } from "./internal/http/openapi.js";
import { tokenService } from "./internal/services/token.service.js";
import { setIdentityActivity, setIdentityMailer, setIdentityUserData, type IdentityActivity, type IdentityMailer, type IdentityUserData } from "./internal/services/ports.js";
import { userRepository } from "./internal/repository/userRepository.js";
import { adminRepository } from "./internal/repository/adminRepository.js";
import { toUserDto, type UserDto } from "./internal/dto.js";

export type { UserDto, IdentityActivity, IdentityMailer, IdentityUserData };

export interface PersonDto {
  id: string;
  name: string;
  email: string;
  role: "student" | "teacher" | "admin";
  adminRole: string | null;
}

export interface IdentityPublicApi {
  /** TokenVerifier for the global `verifyAuth` middleware */
  authenticateRequest(req: Request): Promise<AuthContext>;
  getUser(userId: string): Promise<UserDto | null>;
  /** Names and roles for other modules' lists (activity logs...). */
  peopleByIds(ids: string[]): Promise<PersonDto[]>;
  /** Ids of people with a role and/or matching search text (max 5,000). */
  userIdsMatching(filter: { role?: PersonDto["role"]; q?: string }): Promise<string[]>;
  /** Account numbers for the admin overview. */
  accountCounts(): ReturnType<typeof adminRepository.counts>;
  /** Active students per learning need. */
  learningNeeds(): Promise<{ need: string; students: number }[]>;
  /** For the courses module: "add a student" and the Saved list. */
  activeStudentByEmail(email: string): Promise<{ id: string; name: string } | null>;
  unsaveEverywhere(courseId: string): Promise<void>;
  /** For calendar / support / certificates. */
  activeUserIdsByRoles(roles: ("student" | "teacher")[]): Promise<string[]>;
  personById(userId: string): Promise<PersonDto | null>;
}

export interface IdentityModule {
  name: "identity";
  router: Router;
  api: IdentityPublicApi;
}

/**
 * Identity: accounts, the desktop SSO provider (device key, one device at a time, email codes,
 * first-password change), admin website sign-in, sessions and tokens, and the admin screens for
 * students, teachers and admins. Only src/app.ts imports this file.
 */
export const createIdentityModule = (deps: { mailer: IdentityMailer; activity?: IdentityActivity; userData?: IdentityUserData }): IdentityModule => {
  setIdentityMailer(deps.mailer);
  if (deps.userData) setIdentityUserData(deps.userData);
  if (deps.activity) setIdentityActivity(deps.activity);
  registerIdentityOpenApi();

  const api: IdentityPublicApi = Object.freeze({
    authenticateRequest: (req: Request) => tokenService.authenticateRequest(req),
    getUser: async (userId: string) => {
      const user = await userRepository.findById(userId);
      return user ? toUserDto(user) : null;
    },
    peopleByIds: async (ids: string[]) =>
      (await adminRepository.peopleByIds(ids)).map((p) => ({
        id: String(p._id),
        name: p.name,
        email: p.email,
        role: p.role,
        adminRole: p.role === "admin" ? (p.adminRole ?? "admin") : null,
      })),
    userIdsMatching: (filter: { role?: PersonDto["role"]; q?: string }) => adminRepository.idsMatching(filter),
    accountCounts: () => adminRepository.counts(),
    learningNeeds: async () => (await adminRepository.learningNeeds()).map((r) => ({ need: r._id, students: r.n })),
    activeStudentByEmail: async (email: string) => {
      const row = await adminRepository.activeStudentByEmail(email);
      return row ? { id: String(row._id), name: row.name } : null;
    },
    unsaveEverywhere: (courseId: string) => adminRepository.unsaveEverywhere(courseId),
    activeUserIdsByRoles: async (roles: ("student" | "teacher")[]) => {
      const rows = await adminRepository.activeIdsByRoles(roles);
      return rows;
    },
    personById: async (userId: string) => {
      const [person] = await adminRepository.peopleByIds([userId]);
      return person
        ? {
            id: String(person._id),
            name: person.name,
            email: person.email,
            role: person.role,
            adminRole: person.role === "admin" ? (person.adminRole ?? "admin") : null,
          }
        : null;
    },
  });

  return Object.freeze({ name: "identity" as const, router: makeIdentityRoutes(), api });
};

export default createIdentityModule;
