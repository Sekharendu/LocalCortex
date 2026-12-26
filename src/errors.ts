// Shared typed errors so the ingestion pipeline can catch and report failures without crashing a batch.

export class RerankingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RerankingError";
  }
}

export class UnsupportedFileTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedFileTypeError";
  }
}

export class DocumentReadError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DocumentReadError";
  }
}

export class EmbeddingError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EmbeddingError";
  }
}

export class CollectionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CollectionError";
  }
}

/** The Space holds more documents than the name lookup will read (vectorStore.ts). */
export class DocumentCatalogTooLargeError extends CollectionError {
  constructor(readonly limit: number) {
    super(`Document catalog holds more than ${limit} documents`);
    this.name = "DocumentCatalogTooLargeError";
  }
}

/** documents.json can't be read as a document list, and neither can its backup (documentStore.ts). */
export class DocumentStoreDamagedError extends Error {
  constructor(file: string) {
    super(`The document list ${file} is damaged and there is no usable backup`);
    this.name = "DocumentStoreDamagedError";
  }
}

export class GenerationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "GenerationError";
  }
}
