import type { Router } from "express";
import { makeCertificatesRouters } from "./internal/http/certificates.routes.js";
import { makeCertificatesService } from "./internal/services/certificates.service.js";
import type { CertificatesActivityPort, CertificatesCoursesPort, CertificatesDeps, CertificatesPeoplePort } from "./internal/services/ports.js";

export type { CertificatesActivityPort, CertificatesCoursesPort, CertificatesDeps, CertificatesPeoplePort };
export { CERTIFICATE_CODE } from "./internal/services/certificates.service.js";

export interface CertificatesModule {
  name: "certificates";
  router: Router;
  publicRouter: Router;
}

/** Course completion certificates & public `/verify` check (`certificates` collection). Only src/app.ts imports this. */
export const createCertificatesModule = (deps: CertificatesDeps): CertificatesModule => {
  const service = makeCertificatesService(deps);
  const { router, publicRouter } = makeCertificatesRouters(service);
  return Object.freeze({ name: "certificates" as const, router, publicRouter });
};

export default createCertificatesModule;
