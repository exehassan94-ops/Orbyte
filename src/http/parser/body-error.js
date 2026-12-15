export class BodyError extends Error {
  constructor(code) {
    super(code);
    this.name = "BodyError";
    this.code = code;
  }
}
