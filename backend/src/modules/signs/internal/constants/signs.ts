export const JOB_BUILD_TIMELINE = "signs.build_timeline";
export const JOB_IMPORT_SIGN_PACK = "signs.import_pack";

export const SIGN_PACK_FORMAT_V2 = 2;
export const TRACK_SCALE = 1000;
export const FRAME_SIZE = 147;
export const MAX_PACK_BYTES = 60 * 1024 * 1024;
export const FEATURE_LAYOUT = "holistic-147-v1";

export const CONTRIBUTION_PACK = "contributed";
export const teacherPack = (teacherId: string) => `teacher:${teacherId}`;
export const MIN_CONTRIBUTION_FRAMES = 10;
export const MAX_CONTRIBUTION_FRAMES = 300;
export const RESAMPLE_FRAMES = 32;
