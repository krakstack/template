import { ActorRequired } from "@krak-stack/auth/server";
import { Forbidden } from "@krak-stack/registry/access";
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
} from "effect/http-api";
import { AuditResponse, OrganizationParams } from "./schema";
import { EventQuery } from "@krak-stack/registry/events/schema";

export const AuditApiGroup = HttpApiGroup.make("audit")
  .annotateMerge(
    OpenApi.annotations({
      title: "Audit log",
      description: "Read the active organization's audit history.",
    }),
  )
  .add(
    HttpApiEndpoint.get("listAudit", "/organizations/:organizationId/audit", {
      params: OrganizationParams,
      query: EventQuery,
      success: AuditResponse,
      error: [
        HttpApiError.Unauthorized,
        Forbidden,
        HttpApiError.InternalServerError,
      ],
    }).annotateMerge(
      OpenApi.annotations({
        description:
          "Returns a page of events matching the supplied audit filters.",
        summary:
          "Query paginated audit events across all records in the active organization",
      }),
    ),
  )
  .middleware(ActorRequired());
