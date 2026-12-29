// Runs before every test file. NODE_ENV=test is set by vitest; keep hashing fast and quiet.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123456';
process.env.BCRYPT_ROUNDS = '4';
process.env.BILLING_MODE = 'sandbox';
process.env.EXPOSE_DEV_LINKS = 'true';
process.env.APP_URL = 'http://localhost:5173';
