export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFound extends DomainError {}
export class InvalidInput extends DomainError {}
export class InvalidState extends DomainError {}
export class Conflict extends DomainError {}
export class StorageError extends DomainError {}
export class Unavailable extends DomainError {}
export class Unauthorized extends DomainError {}
export class Forbidden extends DomainError {}
export class UnsupportedMedia extends DomainError {}
