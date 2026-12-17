import { setDefaultTransport } from "./http";
import { createSafeFetch } from "./node";

setDefaultTransport((options) => createSafeFetch(options));

export * from "./index";
