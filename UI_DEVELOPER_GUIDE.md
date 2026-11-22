# ShieldTender — Frontend & UI Developer Onboarding Guide

Welcome to the **ShieldTender** project! 

This guide is specifically written for **frontend and full-stack developers** who may not have deep Web3, Solana, or Zero-Knowledge (ZK) cryptography experience. It gives you the full mental model of the product, walks through the technical architecture, explains the prerequisites (Wallets, Solana CLI, Nargo, Sunspot, Next.js), details the end-to-end user workflow, and outlines what the UI needs to deliver.

---

## Table of Contents

1. [Executive Summary: What is ShieldTender?](#1-executive-summary-what-is-shieldtender)
2. [The Web3 Mental Model for Web2 Developers](#2-the-web3-mental-model-for-web2-developers)
3. [The Core Actors & Roles](#3-the-core-actors--roles)
4. [Protocol Lifecycle (The 6-Step Workflow)](#4-protocol-lifecycle-the-6-step-workflow)
5. [Prerequisites & System Tooling Guide](#5-prerequisites--system-tooling-guide)
   - [A. Essential UI Stack (Required for Everyone)](#a-essential-ui-stack-required-for-everyone)
   - [B. Phantom Wallet & Devnet Setup](#b-phantom-wallet--devnet-setup)
   - [C. Solana CLI & Devnet SOL / USDC](#c-solana-cli--devnet-sol--usdc)
   - [D. Zero-Knowledge Stack: Nargo & Sunspot](#d-zero-knowledge-stack-nargo--sunspot)
6. [Repository Structure & Code Tour](#6-repository-structure--code-tour)
7. [Running the Application Locally](#7-running-the-application-locally)
8. [What the UI Must Achieve (Frontend Directives & UX Goals)](#8-what-the-ui-must-achieve-frontend-directives--ux-goals)
9. [Common Gotchas & Troubleshooting](#9-common-gotchas--troubleshooting)

---

## 1. Executive Summary: What is ShieldTender?

### The Real-World Problem
In traditional procurement (government contracts, corporate requests-for-proposals / RFPs, construction tenders), two major problems exist:
1. **Bid Rigging & Front-Running:** If competitors can see each other's bids before the submission deadline, corrupt insiders or malicious bidders will undercut competitors by \$1 at the last second or leak sensitive pricing data.
2. **Escrow & Payment Risk:** Buyers frequently delay payments after work is delivered, or suppliers demand 100% upfront and abandon the job.

### Why Standard Blockchains Don't Solve This Alone
On public blockchains like Solana or Ethereum, **all transaction data is public by default**. If a supplier submits a bid transaction on-chain, every competitor in the world can immediately inspect the mempool or ledger, see the supplier's exact price, and front-run them.

### The ShieldTender Solution
ShieldTender is a **Confidential Procurement Protocol & Two-Stage Milestone Escrow** built on Solana:
- **Zero-Knowledge Sealed Bids (Commit-Reveal):** Suppliers submit a cryptographic commitment (a Poseidon hash + Groth16 ZK proof) that seals their price and proves they are compliant with regulations **without revealing their actual bid price** to anyone.
- **Fair Reveal & Ranking:** Once the bidding deadline passes, a public "reveal window" opens. Suppliers reveal their secret blinding salt and price. The smart contract automatically verifies the proof and ranks the bids. The lowest valid bid wins.
- **Milestone Escrow:** The buyer locks funds (USDC) upfront in a program-controlled vault. When the winner delivers work in stages, funds are released according to configured milestones (e.g., 40% upon initial delivery, 60% upon final sign-off) via a multisig approval process.
- **Timeout Protection:** If a buyer goes silent, suppliers can claim deemed acceptance after a review window. If a supplier fails to deliver, the buyer can reclaim unspent funds.

---

## 2. The Web3 Mental Model for Web2 Developers

If you come from a traditional React/Node/PostgreSQL stack, here is how the pieces map to concepts you already know:

| Web2 Concept | Solana / Web3 Equivalent in ShieldTender | Notes for UI Developers |
| :--- | :--- | :--- |
| **Backend API / Microservice** | **Solana Smart Contract (Anchor Program)** | Deployed once on Solana Devnet at address `6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q`. |
| **REST / GraphQL / Swagger ABI** | **Anchor IDL (`shieldtender.json`)** | Interface Definition Language. It provides typed JavaScript/TypeScript methods for all contract instructions. |
| **Database Table / Row** | **PDA (Program Derived Address)** | On-chain storage account deterministically derived from seeds (e.g., `[b"tender", tender_id]`, `[b"bid", tender, bidder]`). |
| **User Login / Auth Token (JWT)** | **Phantom Browser Wallet** | The user connects their wallet (Ed25519 public key). Instead of sending a session cookie, the wallet cryptographically signs transactions. |
| **Server-Side Validation Rule** | **Zero-Knowledge Circuit (Noir / Nargo)** | A mathematical circuit compiled into arithmetic constraints. It proves: *(1) Bidder has a regulator signature, (2) Bid is > 0 and <= Max Budget, (3) Bidder knows the secret salt.* |
| **Auth Gateway / Verifier** | **Sunspot Verifier Program** | A Solana on-chain Groth16 SNARK verifier deployed at `84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT`. |

> **Key Takeaway for the UI Developer:** You do **NOT** need to write Rust or deploy smart contracts to build the UI! The smart contract and ZK verifier are **already deployed on Solana Devnet**. Your job is to make the Next.js UI interact smoothly with these programs via wallet adapters.

---

## 3. The Core Actors & Roles

To test and design the UI properly, you must understand the **four distinct roles**:

```mermaid
flowchart LR
    Buyer["1. Buyer (Authority)\nCreates tender & funds USDC escrow"]
    Registrar["2. Independent Registrar\nVets & approves bidder wallets"]
    Seller["3. Seller / Bidder\nSubmits sealed bid & reveals"]
    Approvers["4. Approvers / Multisig\nSign off on completed milestones"]
    
    Buyer -->|Deposits USDC| EscrowVault[On-chain Escrow Vault]
    Registrar -->|approve_bidder| ApprovedList[Approved Bidders PDA]
    ApprovedList -->|Enables bidding| Seller
    Seller -->|commit_bid & reveal_bid| TenderEngine[Tender Ranking Engine]
    Approvers -->|approve_milestone| EscrowVault
    EscrowVault -->|Payout USDC| Seller
```

### 1. The Buyer (Authority)
- **Who they are:** The entity commissioning the work (e.g., government agency, enterprise department, or DAO).
- **Actions in UI:**
  - Initializes a new tender with Title, Scope, Max Budget (USDC), Bid Deadline, and Reveal Deadline.
  - Designates the **Independent Registrar** address and Milestone Approver addresses.
  - Deposits USDC escrow into the program vault.
  - Can cancel the tender *only* before the first bid is committed, or after reveal if zero bids were submitted.
  - Reclaims remaining funds if supplier defaults or delivers under budget.

### 2. The Independent Registrar (Gatekeeper)
- **Who they are:** A compliance officer or credentialing authority responsible for KYC/AML vetting of suppliers.
- **Critical Smart Contract Rule:** `buyer != registrar` (`CustomError::InvalidRegistrar`). The Buyer cannot be the Registrar!
- **Actions in UI:**
  - Connects their wallet.
  - Enters a prospective bidder's Solana wallet address.
  - Calls `approve_bidder` to write an on-chain `ApprovedBidder` PDA record.
  - **Why this exists:** Prevents Sybil attacks and ensures only qualified suppliers consume bid slots (max 10 bidders per tender).

### 3. The Seller / Supplier (Bidder)
- **Who they are:** The vendor competing for the contract.
- **Actions in UI:**
  - Checks if their wallet is on the approved bidder list.
  - Enters their private offer amount.
  - Clicks **Commit Sealed Bid**: The browser generates a random 248-bit secret salt (nonce) and stores it in browser `localStorage`. It submits the commitment hash on-chain.
  - During the **Reveal Window**: Submits their secret nonce + amount + ZK proof to `reveal_bid`. The smart contract verifies the proof against the on-chain verifier.

### 4. Milestone Approvers (2-of-2 Multisig)
- **Who they are:** Inspectors, auditors, or buyer representatives assigned to verify work quality.
- **Actions in UI:**
  - Signs off on milestone 1 (40% tranche) and milestone 2 (60% tranche) after reviewing deliverables.

---

## 4. Protocol Lifecycle (The 6-Step Workflow)

The tender progresses through strict chronological stages. The UI must reflect these stages sequentially:

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             TENDER LIFECYCLE                                    │
└──────────────────────────────────────────────────────────────────────────────────┘
  [Step 1: Init] ──> [Step 2: Approve] ──> [Step 3: Commit] ──> [Step 4: Reveal]
   Buyer deposits     Registrar approves    Bidders submit       Bidders reveal
   USDC escrow        bidders               hash & ZK proof      salt & amount
                                                  │                    │
                                            [Bid Deadline]     [Reveal Deadline]
                                                                       │
                         [Step 6: Milestones] <─── [Step 5: Finalize] ◄┘
                          Approvers release         Permissionless
                          40% and 60% tranches      lowest-bid selection
```

| Step | Action Name | Actor | Timing / Condition | What Happens On-Chain |
| :---: | :--- | :--- | :--- | :--- |
| **1** | `initialize_tender` | **Buyer** | Any time | Escrow vault created; USDC deposited; registrar & deadlines configured. Status = `Active`. |
| **2** | `approve_bidder` | **Registrar** | Before Bid Deadline | Registrar creates an `ApprovedBidder` PDA for the vendor's wallet. |
| **3** | `commit_bid` | **Bidder** | Before Bid Deadline | Bidder submits Poseidon commitment hash. Bid slot registered. Status remains `Active`. |
| **4** | `reveal_bid` | **Bidder** | Between Bid Deadline and Reveal Deadline | Bidder reveals salt + amount + ZK proof. Verifier CPI confirms validity. |
| **5** | `finalize_winner` | **Anyone (Permissionless)** | After Reveal Deadline | Protocol scans all revealed bids, selects the lowest price, locks winner, refunds unused escrow to buyer. Status = `PendingDelivery`. |
| **6** | `approve_milestone` | **Approvers** | During Delivery/Review | Milestone 1 (40%) and Milestone 2 (60%) payouts released to winner's token account. Status = `Completed`. |

---

## 5. Prerequisites & System Tooling Guide

Here is the exact software needed to develop and test the application.

### A. Essential UI Stack (Required for Everyone)

1. **Operating System:** Linux, macOS, or Windows WSL2 (Ubuntu recommended).
2. **Node.js:** v18.x or v20.x (v20+ recommended; v26 works).
   ```bash
   node -v
   npm -v
   ```
3. **Git:** For cloning the repository.
4. **Web Browser:** Google Chrome, Brave, or Microsoft Edge (with Phantom extension installed).

---

### B. Phantom Wallet & Devnet Setup

Phantom is the primary Web3 wallet used to test ShieldTender.

1. **Install Phantom:** Install the browser extension from [phantom.app](https://phantom.app).
2. **Enable Developer / Testnet Mode:**
   - Open Phantom $\rightarrow$ Click Settings (Gear icon at bottom right).
   - Click **Developer Settings**.
   - Toggle **Testnet Mode** to **ON**.
   - Select **Solana Devnet**.
3. **Create 3 Distinct Wallet Accounts in Phantom:**
   To test the complete workflow locally on your machine, you need **3 separate accounts** in the same Phantom extension:
   - **Account 1: "Buyer"** (Initializes the tender, funds escrow).
   - **Account 2: "Registrar"** (Approves bidders; cannot be Account 1!).
   - **Account 3: "Bidder"** (Submits the sealed bid and reveals it).
   *(You can switch between them in Phantom by clicking the top account name dropdown).*

---

### C. Solana CLI & Devnet SOL / USDC

The Solana CLI lets you manage keypairs, check account balances, and request test tokens.

#### 1. Installing Solana CLI
Run the official Solana install script in your terminal:
```bash
sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"
```
Add it to your PATH (add to `~/.bashrc` or `~/.zshrc`):
```bash
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
```
Verify:
```bash
solana --version
```

#### 2. Configure Solana CLI to Devnet
```bash
solana config set --url https://api.devnet.solana.com
```

#### 3. Getting Free Devnet SOL (Gas Tokens)
Transactions on Solana cost a tiny fraction of a cent (gas), paid in SOL. You need Devnet SOL for each of your 3 test accounts:
```bash
# Request 2 SOL for your wallet address
solana airdrop 2 <YOUR_PHANTOM_WALLET_ADDRESS> --url devnet
```
*Note:* If the public Solana faucet is rate-limited, you can also use web faucets like:
- [faucet.solana.com](https://faucet.solana.com)
- [solfaucet.com](https://solfaucet.com)

#### 4. Getting Devnet USDC (Escrow Token)
ShieldTender uses Circle's official Devnet USDC mint:
- **Devnet USDC Mint Address:** `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`
- You can get test USDC from Circle's faucet at: [spl-token-faucet.com](https://spl-token-faucet.com) or transfer mock tokens to the Buyer wallet.

---

### D. Zero-Knowledge Stack: Nargo & Sunspot

> **Important Architecture Note:**
> In ShieldTender, the Next.js backend (`app/src/app/api/zk/route.ts`) handles Poseidon commitment generation and Groth16 proof generation. The browser calls `/api/zk`, and the Next.js server executes `nargo` and `sunspot` on the machine.

#### 1. Nargo CLI (Noir Language Compiler)
Noir is the domain-specific language used to write the zero-knowledge circuit located in `circuits/src/main.nr`.
- **Required Version:** Noir `1.0.0-beta.22` (pinned to match Sunspot verifier compatibility).
- **Installation:**
  ```bash
  # Install noirup (Noir installer)
  curl -L https://raw.githubusercontent.com/noir-lang/noirup/main/install | bash
  source ~/.bashrc
  
  # Install the exact pinned version
  noirup -v 1.0.0-beta.22
  
  # Verify installation
  nargo --version
  ```

#### 2. Sunspot CLI (Groth16 Verifier & Prover for Solana)
Sunspot (developed by Reilabs) converts Noir circuits into Solana-compatible Groth16 zk-SNARK verifiers.
- **Repository:** [github.com/reilabs/sunspot](https://github.com/reilabs/sunspot)
- **Installation:**
  Sunspot is built with Go (requires Go 1.24+):
  ```bash
  go install github.com/reilabs/sunspot/go/cmd/sunspot@latest
  ```
  Ensure `~/go/bin` is in your system PATH:
  ```bash
  export PATH="$HOME/go/bin:$PATH"
  ```
- **What Sunspot produces:**
  - `circuits.pk`: Proving key (used by the prover to create proofs).
  - `circuits.vk`: Verifying key (converted to a Solana on-chain BPF program).
  - The verifier is already compiled and deployed on Devnet at `84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT`.

---

## 6. Repository Structure & Code Tour

```
shieldtender/
├── Anchor.toml                # Anchor configuration & network settings
├── Cargo.toml                 # Rust workspace settings
├── programs/                  # Solana Smart Contracts (Rust)
│   └── shieldtender/          # Core protocol (Tender, Bid, Escrow, Winner ranking)
├── circuits/                  # Zero-Knowledge Noir Circuit
│   ├── Nargo.toml             # Noir circuit package manifest
│   ├── src/main.nr            # Noir ZK logic (compliance sig, budget check, Poseidon hash)
│   └── target/                # Pre-compiled proving keys (.pk) and verifier keys (.vk)
├── commit_helper/             # Lightweight Noir circuit for Poseidon commitment computation
├── scripts/                   # Devnet deployment & end-to-end automation test scripts
│   ├── prepare.mjs            # Computes commitment fixtures
│   └── run_devnet.mjs         # Node script that executed the live Devnet demo
└── app/                       # 👈 FRONTEND NEXT.JS APPLICATION (Where you will work!)
    ├── package.json           # Next.js 14, Tailwind, @solana/web3.js, Anchor 0.32.1
    ├── tailwind.config.js     # Tailwind CSS configuration
    ├── src/
    │   ├── app/
    │   │   ├── layout.tsx     # Root HTML, dark mode class, WalletProvider wrapper
    │   │   ├── page.tsx       # Main single-page dashboard application
    │   │   ├── globals.css    # Tailwind styles, custom dark-navy utility classes
    │   │   └── api/zk/        # Next.js API route that invokes Nargo/Sunspot for proofs
    │   ├── components/
    │   │   ├── Header.tsx     # App title, role selector (Buyer/Seller), Phantom Connect button
    │   │   ├── AppWalletProvider.tsx # Solana ConnectionProvider & WalletProvider
    │   │   ├── WorkflowProgress.tsx  # 6-step visual timeline indicator
    │   │   ├── TenderOverview.tsx    # Details card (Title, Scope, Deadlines, Vault Balance)
    │   │   └── actions/              # 👈 MODULAR ACTION PANELS FOR EACH PROTOCOL STEP
    │   │       ├── InitializeTenderAction.tsx  # Step 1: Init & deposit escrow
    │   │       ├── ApproveBidderAction.tsx     # Step 2: Registrar approvals
    │   │       ├── CommitBidAction.tsx         # Step 3: Sealed bid commitment
    │   │       ├── RevealBidAction.tsx         # Step 4: Proof reveal & verification
    │   │       ├── FinalizeWinnerAction.tsx    # Step 5: Permissionless ranking
    │   │       ├── ApproveMilestoneAction.tsx  # Step 6: 40/60 Milestone multisig signoff
    │   │       ├── CancelTenderAction.tsx      # Emergency cancellation
    │   │       └── DeliveryTimeoutActions.tsx  # Delivery claims & timeout refunds
    │   ├── context/
    │   │   └── TenderContext.tsx  # Global state manager, RPC poller, account subscriber
    │   ├── idl/
    │   │   └── shieldtender.json  # Complete Anchor IDL (smart contract ABI)
    │   └── lib/
    │       ├── constants.ts       # Program IDs, devnet addresses, seeds, regulator keys
    │       ├── anchorClient.ts    # PDA derivation helper functions (Vault, Bid, Approvals)
    │       ├── zkClient.ts        # Client helper calling /api/zk for proofs
    │       ├── bidSecret.ts       # Browser localStorage manager for bidder secrets
    │       └── tokenAmount.ts     # Decimal conversion (Human USDC <-> 6 decimals)
```

---

## 7. Running the Application Locally

Follow these exact steps to start developing:

### Step 1: Clone and Install
```bash
git clone https://github.com/<your-username>/shieldtender.git
cd shieldtender/app
npm install
```

### Step 2: Environment Variables
Create a file named `.env.local` inside `app/`:
```env
# Solana Cluster
NEXT_PUBLIC_SOLANA_CLUSTER=devnet
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com

# Deployed On-Chain Programs
NEXT_PUBLIC_PROGRAM_ID=6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q
NEXT_PUBLIC_VERIFIER_PROGRAM_ID=84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT

# Circle Devnet USDC Mint
NEXT_PUBLIC_TOKEN_MINT=4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU
```

### Step 3: Run the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 8. What the UI Must Achieve (Frontend Directives & UX Goals)

As a frontend developer, your goal is to transform the functional prototype into an intuitive, polished Web3 application that even non-technical procurement officers can use.

### Directive 1: Sequential Workflow Enforcement (Guiding the User)
The procurement process is strictly state-dependent. The UI should make it impossible for a user to get lost:
- Show a **Step Progress Bar (1 through 6)** with clear statuses:
  - `Completed` (Green checkmark)
  - `In Progress / Action Needed` (Highlighted, pulsing)
  - `Locked / Waiting on Deadline` (Muted, padlock icon)
- If the tender is in the **Commit Stage** ($t < \text{bid\_deadline}$), clearly display:
  - A live countdown timer: `"Bidding closes in: 04m 32s"`.
  - Disable Step 4 (Reveal) and Step 5 (Finalize) with a tooltip: `"Reveals open once bidding deadline expires"`.
- If the tender is in the **Reveal Stage** ($\text{bid\_deadline} \le t < \text{reveal\_deadline}$):
  - Highlight Step 4.
  - Show countdown: `"Reveal window closes in: 02m 15s"`.

### Directive 2: Wallet Identity & Context Awareness
Because testing requires switching between **Buyer**, **Registrar**, and **Bidder** wallets, the UI must give instant feedback on who is currently connected:
- In the top header, show a **Role Badge**:
  - `Buyer (Authority)` if the connected wallet equals `tender.authority`.
  - `Independent Registrar` if the connected wallet equals `tender.registrar`.
  - `Approved Bidder` if the connected wallet has an on-chain approval PDA.
  - `Unapproved Guest` if not connected or not approved.
- When an action is restricted (e.g., Step 2 can only be performed by the Registrar), show a helpful warning banner:
  > ⚠️ *Your currently connected wallet is not the Registrar for this tender. Please switch to wallet `5AbC...` in Phantom to approve bidders.*

### Directive 3: Bid Secret Storage & Safe Defaults
In sealed-bid protocols, if a supplier loses their random secret salt, their bid **cannot be revealed or opened**:
- The UI currently saves secrets in `localStorage` (`app/src/lib/bidSecret.ts`).
- **UI Enhancement needed:**
  - Provide an automatic **"Download Secret Backup (.json)"** button when committing a bid.
  - In Step 4 (Reveal), auto-populate the secret salt and amount from `localStorage` if found on the current device.
  - Provide a fallback: "Enter secret salt manually or upload backup JSON" if clearing cache or switching devices.

### Directive 4: Real-Time Transaction Feedback
Solana transactions take ~1-2 seconds to confirm:
- While an action is pending:
  - Show a loading spinner on the button.
  - Disable the button to prevent duplicate submissions.
  - Display a status pill: `"Awaiting signature in Phantom..."` $\rightarrow$ `"Confirming on Solana Devnet..."`.
- On success:
  - Display a toast with the transaction signature and a direct link to Solana Explorer:
    `https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet`.
- On error:
  - Don't just show raw hex codes! Translate common Anchor errors into plain English:
    - `0x1770` (`InvalidRegistrar`): *"The Buyer cannot be the Registrar. Please enter a different wallet address."*
    - `0x1771` (`BidDeadlinePassed`): *"The bidding deadline has closed. Sealed bids are no longer accepted."*
    - `0x1773` (`NotApprovedBidder`): *"This wallet has not been approved by the Registrar."*

### Directive 5: Design & Styling Polish
- Maintain a clean, high-contrast **Dark Navy / Slate theme** using Tailwind CSS.
- Ensure forms have clear labels, helper text, and input validation (e.g., checking that budget is positive, deadline dates are in the future).
- Add copy-to-clipboard icons next to all public keys and PDA addresses.

---

## 9. Common Gotchas & Troubleshooting

### 1. `Error: Port 3000 is in use`
- If another process is holding port 3000, kill it or run Next.js on a different port:
  ```bash
  kill -9 $(lsof -t -i:3000)
  npm run dev
  ```

### 2. `CustomError: InvalidRegistrar`
- **Cause:** When initializing a tender in Step 1, you entered your own Buyer wallet address in the "Registrar Public Key" field.
- **Fix:** In Step 1, generate or paste a *different* Solana wallet address (e.g., your Account 2 in Phantom) as the Registrar.

### 3. `API /api/zk failed: nargo not found`
- **Cause:** The Next.js API route attempted to generate a ZK commitment or proof, but `nargo` is not installed or not in the system's `PATH`.
- **Fix:** Ensure `nargo` is installed via `noirup -v 1.0.0-beta.22` and `which nargo` returns a valid binary path.

### 4. `Submit sealed bid` button is disabled
- **Checklist:**
  - Has the Tender been created?
  - Is your wallet connected?
  - Has the Registrar approved your wallet in Step 2? (Look at `Seller Activity: X approved`).
  - Has the `bid_deadline` passed? If the countdown is at 0s, bidding is closed!

### 5. Transaction simulation failed: `Attempt to debit an account but found no funds`
- **Cause:** Your wallet has 0 SOL to pay for transaction fees.
- **Fix:** Run `solana airdrop 2 <YOUR_WALLET_ADDRESS> --url devnet` or request SOL from a faucet.

---

## 10. Summary Checklist for the UI Developer

When you clone the repo and begin working on the frontend:
- [ ] Connect Phantom to **Solana Devnet** with 3 distinct accounts (Buyer, Registrar, Bidder).
- [ ] Run `npm install` and `npm run dev` in `app/`.
- [ ] Test Step 1: Create a tender with a 10-minute bid window and a 10-minute reveal window.
- [ ] Switch to Account 2 (Registrar) $\rightarrow$ Approve Account 3 (Bidder) in Step 2.
- [ ] Switch to Account 3 (Bidder) $\rightarrow$ Submit a sealed bid in Step 3.
- [ ] Wait for the reveal window $\rightarrow$ Reveal the bid in Step 4.
- [ ] Finalize the winner in Step 5 and verify milestone payout buttons in Step 6.
- [ ] Focus your design work on making these 6 steps as smooth, clear, and foolproof as possible!
