/** An expected problem whose message is safe to show to the person using the app. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 503 = 400,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(`${what} not found.`, 404);
export const forbidden = (message: string) => new AppError(message, 403);
