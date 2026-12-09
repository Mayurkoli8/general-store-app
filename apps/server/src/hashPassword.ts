/** Usage: npm run admin:hash -w @mm/server -- "<password>"  → prints the value for ADMIN_PASSWORD_HASH. */
import { hashSecret } from './auth';

const pw = process.argv[2];
if (!pw || pw.length < 8) {
  console.error('Give a password of at least 8 characters.');
  process.exit(1);
}
console.log(await hashSecret(pw));
