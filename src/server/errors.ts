export class TendError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 403 | 404 | 409 | 500,
    message: string
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends TendError {
  constructor(message: string) {
    super("INVALID_INPUT", 400, message);
  }
}

export class NotFoundError extends TendError {
  constructor(message: string) {
    super("NOT_FOUND", 404, message);
  }
}

export class ForbiddenError extends TendError {
  constructor(message: string) {
    super("FORBIDDEN", 403, message);
  }
}

/** The data folder is missing or a file in it cannot be read or written. */
export class StorageError extends TendError {
  constructor(message: string) {
    super("STORAGE", 500, message);
  }
}

/** The editor command could not be started, so the worktree did not open. */
export class EditorError extends TendError {
  constructor(message: string) {
    super("EDITOR", 500, message);
  }
}

/** Pushing the branch or opening the pull request failed, for a reason git or gh gave. */
export class PublishError extends TendError {
  constructor(message: string) {
    super("PUBLISH", 500, message);
  }
}

/** The request clashes with what is going on, like starting a second fix while one runs. */
export class ConflictError extends TendError {
  constructor(message: string) {
    super("CONFLICT", 409, message);
  }
}
