import "./load";
import {checkStartup} from "@noisia/db/runtime-environment.mjs";

// Run before importing Redis, the database pool or any queue consumers.
checkStartup("worker",process.env);
