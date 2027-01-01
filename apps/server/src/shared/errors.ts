export class DomainError extends Error {
  constructor(
    message: string,
    /** Stable id of the problem for the app, when it needs to tell it from others. */
    readonly code?: string,
    readonly logText: string = message,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFound extends DomainError {}
export class InvalidInput extends DomainError {}
export class InvalidState extends DomainError {}
export class Conflict extends DomainError {}
export class StorageError extends DomainError {}
export class PayloadTooLarge extends DomainError {}
export class Unavailable extends DomainError {}
export class Unauthorized extends DomainError {}
export class Forbidden extends DomainError {}
export class UnsupportedMedia extends DomainError {}
