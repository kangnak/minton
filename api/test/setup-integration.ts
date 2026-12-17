// Point the integration suite at its own database and at the local emulator,
// before any module reads these values at import time.
process.env.COSMOS_DATABASE = process.env.COSMOS_TEST_DATABASE || 'minton-integration-test';
process.env.COSMOS_CONNECTION_STRING =
  process.env.COSMOS_CONNECTION_STRING ||
  'AccountEndpoint=http://localhost:8081/;AccountKey=C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';
process.env.ALLOWED_USERS = 'aad:boss@club.io';
delete process.env.ALLOWED_EMAILS;
delete process.env.AUTH_PROVIDERS;
delete process.env.PUBLIC_READ;

export {};
