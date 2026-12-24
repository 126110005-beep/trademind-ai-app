// These tests write rows. Refuse to run against anything but a local database.
const url = process.env.DATABASE_URL ?? "";
const isLocal = url.startsWith("file:") || /^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)[:/]/.test(url);
if (!isLocal) {
  throw new Error("npm run test:db needs DATABASE_URL to point at a local throwaway database.");
}
