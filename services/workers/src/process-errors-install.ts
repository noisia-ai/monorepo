// Imported first by the entry point, so the handlers exist before any queue connects.
import { fatalAlertV1, installFatalErrorHandlersV1 } from "./process-errors";

installFatalErrorHandlersV1(process, undefined, fatalAlertV1(process.env.NOISIA_WORKER_FATAL_WEBHOOK_URL));
