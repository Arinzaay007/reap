// Fund a Stellar testnet account via Friendbot. Testnet only.
// Usage: npm run fund-testnet -- G...
// Never run this against a mainnet account — Friendbot is testnet-only.
import { fund } from '../src/stellar.js';

const publicKey = process.argv[2];
if (!publicKey) {
  console.error('Usage: npm run fund-testnet -- <testnet public key G...>');
  process.exit(1);
}
try {
  const result = await fund(publicKey);
  console.log(result.alreadyExists ? `Account already exists: ${publicKey}` : `Funded testnet account: ${publicKey}`);
  console.log('Check it at https://stellar.expert/explorer/testnet/account/' + publicKey);
} catch (err) {
  console.error(`Funding failed: ${err.message}`);
  process.exit(1);
}
