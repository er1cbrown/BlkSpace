# Launch skeleton (BKSPC + BI9)

Status: technical skeleton only. No mint/contract is configured in this build. WB is in-app points (not cash) and never auto-converts.

## BKSPC (Solana, canonical settlement)
- Token: Token-2022 mint, symbol `BKSPC`. WB settles only as BKSPC by explicit withdrawal at published ratio (1000 WB = 1 BKSPC) after gates.
- Code/config already wired:
  - `src/lib/bkspc-config.ts` reads `VITE_SOLANA_CLUSTER` / `VITE_BKSPC_MINT` / `VITE_BKSPC_PUMPFUN` (or operator localStorage).
  - `src/components/economy/BkspcMainnetPanel.tsx` shows mint/cluster/explorer + ratio.
  - `server/weixnet.mjs` reports RPC reachability + configured mint via `BKSPC_*` env; surfaced on `/api/weixnet/status` and BLKSHI.
- Launch steps:
  1. Legal/compliance review for the settlement/withdrawal flow.
  2. Create/fund Token-2022 mint (devnet first, then mainnet-beta). Record mint authority/multisig; keep keys off client.
  3. Set env: `VITE_SOLANA_CLUSTER`, `VITE_BKSPC_MINT` (and server `BKSPC_MINT/RPC/CLUSTER`).
  4. Verify: BLKSHI shows mint configured + RPC reachable; explorer link resolves; withdrawal stays gated by Cred/explicit action.
  5. Only then publish a coin page (`VITE_BKSPC_PUMPFUN`) if used.

## BI9 (Ethereum, separate ERC-20)
- Token: `BI9` / `BLACKINCCOIN`, ERC-20, Ethereum. Separate treasury/book token; NOT WB settlement, not purchasable via WB.
- Code/config wired:
  - `contracts/BI9.sol` skeleton (cap=0, minter unset, owner-set minter). `contracts/README.txt`.
  - `src/lib/blkcore-finance.ts` + `src/components/economy/Bi9BookCard.tsx` read/display `VITE_BI9_CONTRACT/CHAIN_ID`.
  - `server/weixnet.mjs` reports BI9 RPC + configured contract via `BI9_*` env.
- Launch steps:
  1. Legal/compliance review + contract audit; decide cap/issuance (skeleton defaults cap 0).
  2. Deploy (testnet first) from a secured deployer; set minter only per approved plan; verify source.
  3. Set env: `VITE_BI9_CONTRACT`, `VITE_BI9_CHAIN_ID`, RPCs.
  4. Verify: BLKSHI/BI9 card shows deployed contract + chain; no WB conversion paths (enforced by design).

## Guardrails (keep)
- No auto WB conversion. No “send funds to personal wallet”. No mint/withdraw without explicit gates.
- Real liquidity/price requires deployed on-chain assets + market; code cannot guarantee price.
