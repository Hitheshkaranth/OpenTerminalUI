import { describe, expect, it } from "vitest";

import { loginErrorKey } from "../utils/loginErrorKey";

describe("loginErrorKey", () => {
  const cases: [unknown, string][] = [
    [{ response: { status: 423 } }, "ACCOUNT LOCKED - TOO MANY FAILED ATTEMPTS. TRY AGAIN IN 15 MINUTES"],
    [{ response: { status: 429 } }, "TOO MANY ATTEMPTS - SLOW DOWN AND RETRY SHORTLY"],
    [{ response: { status: 401 } }, "AUTHENTICATION FAILED"],
    [{ response: { status: 403 } }, "AUTHENTICATION FAILED"],
    [{ response: { status: 400 } }, "AUTHENTICATION FAILED"],
    [{ response: { status: 500 } }, "LOGIN SERVICE UNAVAILABLE - TRY AGAIN SHORTLY"],
    [{ response: { status: 503 } }, "LOGIN SERVICE UNAVAILABLE - TRY AGAIN SHORTLY"],
    [{ response: { status: 599 } }, "LOGIN SERVICE UNAVAILABLE - TRY AGAIN SHORTLY"],
    [{ code: "ERR_NETWORK" }, "CANNOT REACH LOGIN SERVICE - CHECK YOUR CONNECTION"],
    [{ code: "ECONNABORTED" }, "CANNOT REACH LOGIN SERVICE - CHECK YOUR CONNECTION"],
    [{ code: "ETIMEDOUT" }, "CANNOT REACH LOGIN SERVICE - CHECK YOUR CONNECTION"],
    [null, "AUTHENTICATION FAILED"],
    [{ code: "ERR_CANCELED" }, "AUTHENTICATION FAILED"],
  ];

  it.each(cases)("maps %j to the expected message", (error, expected) => {
    expect(loginErrorKey(error)).toBe(expected);
  });
});
