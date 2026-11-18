export function notFound(request, response) {
  response.status(404).json({ message: `Route not found: ${request.method} ${request.originalUrl}` });
}

export function errorHandler(error, _request, response, _next) {
  console.error(error);

  const status = error.status ?? 500;
  response.status(status).json({
    message: status === 500 ? 'An unexpected server error occurred.' : error.message,
  });
}

