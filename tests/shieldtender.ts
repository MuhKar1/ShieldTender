import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { assert } from "chai";
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  createMint,
  createMintToInstruction,
  getAccount,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { Shieldtender } from "../target/types/shieldtender";

const { BN } = anchor;

describe("shieldtender auction flow", () => {
  anchor.setProvider(anchor.AnchorProvider.env());
  const program = anchor.workspace.shieldtender as Program<Shieldtender>;
  const provider = anchor.getProvider() as anchor.AnchorProvider;
  const VAULT_SEED = Buffer.from("vault");
  const BID_SEED = Buffer.from("bid");
  const APPROVED_BIDDER_SEED = Buffer.from("approved_bidder");
  const DECIMALS = 6;
  const MAX_BUDGET = new BN(10_000_000);
  const regulatorPubKeyX = Array(32).fill(1);
  const regulatorPubKeyY = Array(32).fill(2);

  let mint: PublicKey;
  let buyer: Keypair;
  let registrar: Keypair;
  let approver: Keypair;
  let approver2: Keypair;
  let bidder: Keypair;
  let buyerAta: PublicKey;
  let bidderAta: PublicKey;
  let approverAta: PublicKey;

  const vaultPda = (tender: PublicKey) =>
    PublicKey.findProgramAddressSync(
      [VAULT_SEED, tender.toBuffer()],
      program.programId
    )[0];
  const bidPda = (tender: PublicKey, bidderKey: PublicKey) =>
    PublicKey.findProgramAddressSync(
      [BID_SEED, tender.toBuffer(), bidderKey.toBuffer()],
      program.programId
    )[0];
  const approvedBidderPda = (tender: PublicKey, bidderKey: PublicKey) =>
    PublicKey.findProgramAddressSync(
      [APPROVED_BIDDER_SEED, tender.toBuffer(), bidderKey.toBuffer()],
      program.programId
    )[0];
  const fund = async (key: PublicKey) => {
    const sig = await provider.connection.requestAirdrop(
      key,
      5 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(sig);
  };
  const advanceTestClock = async (transactions: number) => {
    for (let i = 0; i < transactions; i++) {
      const tx = new anchor.web3.Transaction().add(
        anchor.web3.SystemProgram.transfer({
          fromPubkey: buyer.publicKey,
          toPubkey: approver.publicKey,
          lamports: 1,
        })
      );
      await provider.sendAndConfirm(tx, [buyer]);
    }
  };
  const chainTimestamp = async () => {
    const slot = await provider.connection.getSlot("confirmed");
    const blockTime = await provider.connection.getBlockTime(slot);
    return blockTime ?? Math.floor(Date.now() / 1000);
  };
  const advanceClockUntil = async (targetTimestamp: number) => {
    for (let attempts = 0; attempts < 25; attempts++) {
      if ((await chainTimestamp()) >= targetTimestamp) return;
      await advanceTestClock(1);
    }
    assert.fail(`local clock did not reach timestamp ${targetTimestamp}`);
  };
  // Surfpool-only fixture setup: model the state produced by a successful
  // finalization without depending on the intentionally fail-closed verifier.
  const setProgramAccountFixture = async (
    publicKey: PublicKey,
    accountName: string,
    account: unknown
  ) => {
    const data = await program.coder.accounts.encode(accountName, account);
    const info = await provider.connection.getAccountInfo(publicKey);
    assert.isNotNull(info);
    const response = await (provider.connection as any)._rpcRequest(
      "surfnet_setAccount",
      [
        publicKey.toBase58(),
        {
          lamports: info!.lamports,
          data: Buffer.from(data).toString("hex"),
          owner: program.programId.toBase58(),
          executable: false,
        },
      ]
    );
    assert.isUndefined(response.error, JSON.stringify(response.error));
  };
  const setTenderFixture = async (
    tender: Keypair,
    changes: Record<string, unknown>
  ) => {
    const account = await program.account.tender.fetch(tender.publicKey);
    Object.assign(account, changes);
    await setProgramAccountFixture(tender.publicKey, "tender", account);
  };
  const preparePendingTender = async (
    tender: Keypair,
    options: {
      milestoneStartedAt?: number;
      claimedAt?: number;
      deliveryWindow?: number;
      reviewWindow?: number;
      milestone?: number;
    } = {}
  ) => {
    const now = await chainTimestamp();
    await setTenderFixture(tender, {
      status: { pendingDelivery: {} },
      winner: bidder.publicKey,
      winnerTokenAccount: bidderAta,
      winningBidAmount: MAX_BUDGET,
      milestone: options.milestone ?? 0,
      approvalBitmap: 0,
      deliveryWindow: new BN(options.deliveryWindow ?? 30),
      reviewWindow: new BN(options.reviewWindow ?? 30),
      milestoneStartedAt: new BN(options.milestoneStartedAt ?? now),
      claimedAt: new BN(options.claimedAt ?? 0),
    });
    return now;
  };
  const initialize = async (
    tender: Keypair,
    bidDelaySeconds = 120,
    revealDelaySeconds = 120,
    registrarKey = registrar.publicKey,
    deliveryWindow = 180,
    reviewWindow = 60,
    title = "Demo public works tender",
    description = "Repair and accessibility upgrades for a community facility."
  ) => {
    const currentSlot = await provider.connection.getSlot("confirmed");
    const chainTime = await provider.connection.getBlockTime(currentSlot);
    const now = Math.max(Math.floor(Date.now() / 1000), chainTime ?? 0);
    const bidDeadline = now + bidDelaySeconds;
    const revealDeadline = bidDeadline + revealDelaySeconds;
    const mintTransaction = new anchor.web3.Transaction({ feePayer: buyer.publicKey }).add(
      createMintToInstruction(
        mint,
        buyerAta,
        buyer.publicKey,
        BigInt(MAX_BUDGET.toString())
      )
    );
    for (let attempt = 0; ; attempt++) {
      const mintBlockhash = await provider.connection.getLatestBlockhash("processed");
      mintTransaction.recentBlockhash = mintBlockhash.blockhash;
      mintTransaction.lastValidBlockHeight = mintBlockhash.lastValidBlockHeight;
      try {
        const mintSignature = await provider.connection.sendTransaction(
          mintTransaction,
          [buyer]
        );
        await provider.connection.confirmTransaction(
          { ...mintBlockhash, signature: mintSignature },
          "processed"
        );
        break;
      } catch (error) {
        if (attempt >= 2 || !String(error).includes("Blockhash not found")) {
          throw error;
        }
      }
    }
    await program.methods
      .initializeTender(
        MAX_BUDGET,
        registrarKey,
        regulatorPubKeyX,
        regulatorPubKeyY,
        [approver.publicKey, approver2.publicKey],
        2,
        new BN(bidDeadline),
        new BN(revealDeadline),
        new BN(deliveryWindow),
        new BN(reviewWindow),
        title,
        description
      )
      .accountsPartial({
        tender: tender.publicKey,
        authority: buyer.publicKey,
        tokenMint: mint,
        buyerTokenAccount: buyerAta,
        vaultAccount: vaultPda(tender.publicKey),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([buyer, tender])
      .rpc();
    await program.methods
      .approveBidder(bidder.publicKey)
      .accountsPartial({
        tender: tender.publicKey,
        registrar: registrar.publicKey,
        approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
        systemProgram: SystemProgram.programId,
      })
      .signers([registrar])
      .rpc();
    return { bidDeadline, revealDeadline };
  };

  before(async () => {
    buyer = Keypair.generate();
    registrar = Keypair.generate();
    approver = Keypair.generate();
    approver2 = Keypair.generate();
    bidder = Keypair.generate();
    await Promise.all(
      [buyer, registrar, approver, approver2, bidder].map((kp) =>
        fund(kp.publicKey)
      )
    );
    mint = await createMint(
      provider.connection,
      buyer,
      buyer.publicKey,
      null,
      DECIMALS
    );
    buyerAta = (
      await getOrCreateAssociatedTokenAccount(
        provider.connection,
        buyer,
        mint,
        buyer.publicKey
      )
    ).address;
    bidderAta = (
      await getOrCreateAssociatedTokenAccount(
        provider.connection,
        buyer,
        mint,
        bidder.publicKey
      )
    ).address;
    approverAta = (
      await getOrCreateAssociatedTokenAccount(
        provider.connection,
        buyer,
        mint,
        approver.publicKey
      )
    ).address;
  });

  it("escrows the buyer budget and records the buyer-selected deadlines and multisig", async () => {
    const tender = Keypair.generate();
    const { bidDeadline, revealDeadline } = await initialize(tender);
    const account = await program.account.tender.fetch(tender.publicKey);
    assert.equal(account.maxBudget.toString(), MAX_BUDGET.toString());
    assert.equal(account.bidDeadline.toString(), bidDeadline.toString());
    assert.equal(account.revealDeadline.toString(), revealDeadline.toString());
    assert.equal(account.approverCount, 2);
    assert.equal(account.approvalThreshold, 2);
    assert.isFalse(
      account.approvers.slice(0, 2).some((key) => key.equals(buyer.publicKey)),
      "the demo multisig should use independent approver wallets"
    );
    assert.equal(account.approvedBidderCount, 1);
    assert.equal(account.deliveryWindow.toString(), "180");
    assert.equal(account.reviewWindow.toString(), "60");
    assert.equal(account.title, "Demo public works tender");
    assert.equal(account.description, "Repair and accessibility upgrades for a community facility.");
    assert.equal(account.milestoneStartedAt.toString(), "0");
    assert.equal(account.claimedAt.toString(), "0");
    assert.equal(
      (
        await getAccount(provider.connection, vaultPda(tender.publicKey))
      ).amount.toString(),
      MAX_BUDGET.toString()
    );
  });

  it("rejects attempted rebidding from the same wallet", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const commit = (value: number) =>
      program.methods
        .commitBid(Array(32).fill(value))
        .accountsPartial({
          tender: tender.publicKey,
          bid: bidPda(tender.publicKey, bidder.publicKey),
          approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
          bidder: bidder.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .signers([bidder])
        .rpc();
    await commit(3);
    let rejected = false;
    try {
      await commit(4);
    } catch {
      rejected = true;
    }
    assert.isTrue(
      rejected,
      "a second commitment for the same tender and wallet must fail"
    );
    const bid = await program.account.bid.fetch(
      bidPda(tender.publicKey, bidder.publicKey)
    );
    assert.deepEqual(bid.commitment, Array(32).fill(3));
  });

  it("rejects invalid multisig configurations", async () => {
    const tender = Keypair.generate();
    const slot = await provider.connection.getSlot("confirmed");
    const chainTime = await provider.connection.getBlockTime(slot);
    const deadline =
      Math.max(Math.floor(Date.now() / 1000), chainTime ?? 0) + 120;
    await mintTo(
      provider.connection,
      buyer,
      mint,
      buyerAta,
      buyer.publicKey,
      BigInt(MAX_BUDGET.toString())
    );
    let rejected = false;
    try {
      await program.methods
        .initializeTender(
          MAX_BUDGET,
          registrar.publicKey,
          regulatorPubKeyX,
          regulatorPubKeyY,
          [approver.publicKey, approver2.publicKey],
          1,
          new BN(deadline),
          new BN(deadline + 120),
          new BN(180),
          new BN(60),
          "Invalid threshold test",
          "Tender metadata for validation testing."
        )
        .accountsPartial({
          tender: tender.publicKey,
          authority: buyer.publicKey,
          tokenMint: mint,
          buyerTokenAccount: buyerAta,
          vaultAccount: vaultPda(tender.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([buyer, tender])
        .rpc();
    } catch {
      rejected = true;
    }
    assert.isTrue(
      rejected,
      "the approval threshold must be at least two distinct approvers"
    );

    // An approver who is also the buyer (or the registrar) could satisfy the
    // threshold alone, so the multisig would be a single-signature release.
    for (const conflicted of [
      [buyer.publicKey, approver2.publicKey],
      [registrar.publicKey, approver2.publicKey],
    ]) {
      let conflictRejected = false;
      try {
        await program.methods
          .initializeTender(
            MAX_BUDGET,
            registrar.publicKey,
            regulatorPubKeyX,
            regulatorPubKeyY,
            conflicted,
            2,
            new BN(deadline),
            new BN(deadline + 120),
            new BN(180),
            new BN(60),
            "Conflicted approver test",
            "Tender metadata for validation testing."
          )
          .accountsPartial({
            tender: tender.publicKey,
            authority: buyer.publicKey,
            tokenMint: mint,
            buyerTokenAccount: buyerAta,
            vaultAccount: vaultPda(tender.publicKey),
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([buyer, tender])
          .rpc();
      } catch {
        conflictRejected = true;
      }
      assert.isTrue(
        conflictRejected,
        `approver ${conflicted[0].toBase58()} must be independent of buyer and registrar`
      );
    }
  });

  it("rejects zero delivery or review windows", async () => {
    const tender = Keypair.generate();
    let rejected = false;
    try {
      await initialize(tender, 120, 120, registrar.publicKey, 0, 60);
    } catch (err) {
      rejected = true;
      assert.include(String(err), "InvalidWindow");
    }
    assert.isTrue(rejected, "timeout windows must both be positive");
  });

  it("requires tender scope text and enforces its byte limits", async () => {
    const emptyTitleTender = Keypair.generate();
    let emptyRejected = false;
    try {
      await initialize(emptyTitleTender, 120, 120, registrar.publicKey, 180, 60, "  ", "A valid scope description.");
    } catch (err) {
      emptyRejected = true;
      assert.include(String(err), "InvalidTenderMetadata");
    }
    assert.isTrue(emptyRejected, "an empty tender title must fail");

    const longDescriptionTender = Keypair.generate();
    let longRejected = false;
    try {
      await initialize(longDescriptionTender, 120, 120, registrar.publicKey, 180, 60, "Valid title", "x".repeat(301));
    } catch (err) {
      longRejected = true;
      assert.include(String(err), "InvalidTenderMetadata");
    }
    assert.isTrue(longRejected, "oversized scope text must fail");
  });

  it("rejects Token-2022 escrow mints", async () => {
    const tender = Keypair.generate();
    const token2022Mint = await createMint(
      provider.connection,
      buyer,
      buyer.publicKey,
      null,
      DECIMALS,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    const token2022BuyerAta = (
      await getOrCreateAssociatedTokenAccount(
        provider.connection,
        buyer,
        token2022Mint,
        buyer.publicKey,
        false,
        undefined,
        undefined,
        TOKEN_2022_PROGRAM_ID
      )
    ).address;
    await mintTo(
      provider.connection,
      buyer,
      token2022Mint,
      token2022BuyerAta,
      buyer.publicKey,
      BigInt(MAX_BUDGET.toString()),
      [],
      undefined,
      TOKEN_2022_PROGRAM_ID
    );

    const now = await chainTimestamp();
    let rejected = false;
    try {
      await program.methods
        .initializeTender(
          MAX_BUDGET,
          registrar.publicKey,
          regulatorPubKeyX,
          regulatorPubKeyY,
          [approver.publicKey, approver2.publicKey],
          2,
          new BN(now + 120),
          new BN(now + 240),
          new BN(180),
          new BN(60),
          "Unsupported token test",
          "Tender metadata for token-program validation testing."
        )
        .accountsPartial({
          tender: tender.publicKey,
          authority: buyer.publicKey,
          tokenMint: token2022Mint,
          buyerTokenAccount: token2022BuyerAta,
          vaultAccount: vaultPda(tender.publicKey),
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([buyer, tender])
        .rpc();
    } catch (err) {
      rejected = true;
      assert.include(String(err), "UnsupportedTokenProgram");
    }
    assert.isTrue(rejected, "escrow initialization must reject Token-2022");
  });

  it("rejects timeout actions outside PendingDelivery and from a non-winner", async () => {
    const tender = Keypair.generate();
    await initialize(tender);

    let claimRejected = false;
    try {
      await program.methods
        .claimDelivery()
        .accountsPartial({ tender: tender.publicKey, winner: buyer.publicKey })
        .signers([buyer])
        .rpc();
    } catch (err) {
      claimRejected = true;
      assert.include(String(err), "Unauthorized");
    }
    assert.isTrue(claimRejected, "a non-winner cannot claim delivery");

    await setTenderFixture(tender, { winner: bidder.publicKey });
    let wrongStateRejected = false;
    try {
      await program.methods
        .claimDelivery()
        .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
        .signers([bidder])
        .rpc();
    } catch {
      wrongStateRejected = true;
    }
    assert.isTrue(wrongStateRejected, "a claim requires PendingDelivery");

    let reviewReleaseRejected = false;
    try {
      await program.methods
        .releaseAfterReview()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          winnerTokenAccount: bidderAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } catch {
      reviewReleaseRejected = true;
    }
    assert.isTrue(reviewReleaseRejected, "a tender without a claim cannot release");

    let reclaimRejected = false;
    try {
      await program.methods
        .reclaimUndelivered()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: buyerAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } catch {
      reclaimRejected = true;
    }
    assert.isTrue(reclaimRejected, "an Active tender cannot be reclaimed as undelivered");
  });

  it("enforces winner-only, single delivery claims strictly before the deadline", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const now = await preparePendingTender(tender, { deliveryWindow: 30 });

    let nonWinnerRejected = false;
    try {
      await program.methods
        .claimDelivery()
        .accountsPartial({ tender: tender.publicKey, winner: buyer.publicKey })
        .signers([buyer])
        .rpc();
    } catch {
      nonWinnerRejected = true;
    }
    assert.isTrue(nonWinnerRejected);

    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    const claimed = await program.account.tender.fetch(tender.publicKey);
    assert.isAbove(claimed.claimedAt.toNumber(), 0);
    assert.isBelow(claimed.claimedAt.toNumber(), now + 30);

    let duplicateRejected = false;
    try {
      await program.methods
        .claimDelivery()
        .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
        .signers([bidder])
        .rpc();
    } catch {
      duplicateRejected = true;
    }
    assert.isTrue(duplicateRejected, "a milestone may only be claimed once");

    const expiredTender = Keypair.generate();
    await initialize(expiredTender);
    const expiredAt = await chainTimestamp();
    await preparePendingTender(expiredTender, {
      milestoneStartedAt: expiredAt,
      deliveryWindow: 3,
    });
    await advanceClockUntil(expiredAt + 3);
    let lateClaimRejected = false;
    try {
      await program.methods
        .claimDelivery()
        .accountsPartial({ tender: expiredTender.publicKey, winner: bidder.publicKey })
        .signers([bidder])
        .rpc();
    } catch {
      lateClaimRejected = true;
    }
    assert.isTrue(lateClaimRejected, "claims at or after the deadline must fail");
  });

  it("releases both tranches permissionlessly after their review windows", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const now = await chainTimestamp();
    await preparePendingTender(tender, {
      claimedAt: 0,
      deliveryWindow: 30,
      reviewWindow: 3,
    });
    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    const firstClaim = await program.account.tender.fetch(tender.publicKey);
    await advanceClockUntil(firstClaim.claimedAt.toNumber() + 3);
    const bidderBefore = BigInt(
      (await getAccount(provider.connection, bidderAta)).amount
    );

    await program.methods
      .releaseAfterReview()
      .accountsPartial({
        tender: tender.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        winnerTokenAccount: bidderAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    const afterFirst = await program.account.tender.fetch(tender.publicKey);
    assert.equal(afterFirst.milestone, 1);
    assert.equal(afterFirst.claimedAt.toString(), "0");
    assert.isAbove(afterFirst.milestoneStartedAt.toNumber(), now - 5);

    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    const secondClaim = await program.account.tender.fetch(tender.publicKey);
    await setTenderFixture(tender, { reviewWindow: new BN(3) });
    await advanceClockUntil(secondClaim.claimedAt.toNumber() + 3);
    await program.methods
      .releaseAfterReview()
      .accountsPartial({
        tender: tender.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        winnerTokenAccount: bidderAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();

    const completed = await program.account.tender.fetch(tender.publicKey);
    const bidderAfter = BigInt(
      (await getAccount(provider.connection, bidderAta)).amount
    );
    assert.ok((completed.status as any).completed);
    assert.equal(completed.milestone, 2);
    assert.equal(completed.claimedAt.toString(), "0");
    assert.equal((bidderAfter - bidderBefore).toString(), MAX_BUDGET.toString());
  });

  it("requires a claim and elapsed review window before permissionless release", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    await preparePendingTender(tender, { reviewWindow: 30 });
    const release = () =>
      program.methods
        .releaseAfterReview()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          winnerTokenAccount: bidderAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    let noClaimRejected = false;
    try {
      await release();
    } catch {
      noClaimRejected = true;
    }
    assert.isTrue(noClaimRejected);

    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    let earlyReleaseRejected = false;
    try {
      await release();
    } catch {
      earlyReleaseRejected = true;
    }
    assert.isTrue(earlyReleaseRejected, "release must wait for review_window");
  });

  it("rejects milestone approval before any delivery is claimed", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    await preparePendingTender(tender);
    const approve = () =>
      program.methods
        .approveMilestone()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          winnerTokenAccount: bidderAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([
          { pubkey: approver.publicKey, isSigner: true, isWritable: false },
          { pubkey: approver2.publicKey, isSigner: true, isWritable: false },
        ])
        .signers([approver, approver2])
        .rpc();

    let unclaimedRejected = false;
    try {
      await approve();
    } catch {
      unclaimedRejected = true;
    }
    assert.isTrue(
      unclaimedRejected,
      "a tranche must not be released with no delivery claim on record"
    );
    // Funds must not have moved: the vault still holds the full budget.
    assert.equal(
      (await getAccount(provider.connection, vaultPda(tender.publicKey))).amount.toString(),
      MAX_BUDGET.toString()
    );

    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    await approve();
    assert.equal(
      (await program.account.tender.fetch(tender.publicKey)).milestone,
      1,
      "approval succeeds once a claim exists"
    );
  });

  it("refunds exactly the unreleased balance after an unclaimed delivery deadline", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const now = await chainTimestamp();
    await preparePendingTender(tender, {
      milestoneStartedAt: now,
      deliveryWindow: 3,
    });
    await advanceClockUntil(now + 3);
    const buyerBefore = BigInt((await getAccount(provider.connection, buyerAta)).amount);
    await program.methods
      .reclaimUndelivered()
      .accountsPartial({
        tender: tender.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        buyerTokenAccount: buyerAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    const buyerAfter = BigInt((await getAccount(provider.connection, buyerAta)).amount);
    const account = await program.account.tender.fetch(tender.publicKey);
    assert.ok((account.status as any).defaulted);
    assert.equal((buyerAfter - buyerBefore).toString(), MAX_BUDGET.toString());
    assert.equal(
      (await getAccount(provider.connection, vaultPda(tender.publicKey))).amount.toString(),
      "0"
    );

    for (const action of [
      () =>
        program.methods
          .claimDelivery()
          .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
          .signers([bidder])
          .rpc(),
      () =>
        program.methods
          .releaseAfterReview()
          .accountsPartial({
            tender: tender.publicKey,
            tokenMint: mint,
            vaultAccount: vaultPda(tender.publicKey),
            winnerTokenAccount: bidderAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .rpc(),
      () =>
        program.methods
          .approveMilestone()
          .accountsPartial({
            tender: tender.publicKey,
            tokenMint: mint,
            vaultAccount: vaultPda(tender.publicKey),
            winnerTokenAccount: bidderAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .remainingAccounts([
            { pubkey: approver.publicKey, isSigner: true, isWritable: false },
            { pubkey: approver2.publicKey, isSigner: true, isWritable: false },
          ])
          .signers([approver, approver2])
          .rpc(),
    ]) {
      let rejected = false;
      try {
        await action();
      } catch {
        rejected = true;
      }
      assert.isTrue(rejected, "a Defaulted tender cannot release funds");
    }
  });

  it("refunds the remaining balance when delivery defaults on milestone two", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    await preparePendingTender(tender);
    // Approvals pay out only against a claimed delivery, so claim milestone one
    // first; the default under test is the second one.
    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    const firstMilestoneStarted = (await program.account.tender.fetch(tender.publicKey))
      .milestoneStartedAt.toNumber();
    await program.methods
      .approveMilestone()
      .accountsPartial({
        tender: tender.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        winnerTokenAccount: bidderAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: approver.publicKey, isSigner: true, isWritable: false },
        { pubkey: approver2.publicKey, isSigner: true, isWritable: false },
      ])
      .signers([approver, approver2])
      .rpc();
    const afterApproval = await program.account.tender.fetch(tender.publicKey);
    assert.equal(afterApproval.milestone, 1);
    assert.equal(afterApproval.claimedAt.toString(), "0");
    assert.isAtLeast(afterApproval.milestoneStartedAt.toNumber(), firstMilestoneStarted);

    const remaining = BigInt(
      (await getAccount(provider.connection, vaultPda(tender.publicKey))).amount
    );
    const afterFirstApproval = await program.account.tender.fetch(tender.publicKey);
    await setTenderFixture(tender, {
      deliveryWindow: new BN(3),
      claimedAt: new BN(0),
    });
    await advanceClockUntil(afterFirstApproval.milestoneStartedAt.toNumber() + 3);
    const buyerBefore = BigInt((await getAccount(provider.connection, buyerAta)).amount);
    await program.methods
      .reclaimUndelivered()
      .accountsPartial({
        tender: tender.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        buyerTokenAccount: buyerAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    const buyerAfter = BigInt((await getAccount(provider.connection, buyerAta)).amount);
    assert.equal((buyerAfter - buyerBefore).toString(), remaining.toString());
    assert.equal(remaining.toString(), "6000000");
    assert.ok((await program.account.tender.fetch(tender.publicKey).then((x) => x.status) as any).defaulted);
  });

  it("rejects reclaim with an existing claim or a buyer token account owned by another wallet", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const start = await preparePendingTender(tender, { deliveryWindow: 30 });
    let earlyRefundRejected = false;
    try {
      await program.methods
        .reclaimUndelivered()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: buyerAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } catch {
      earlyRefundRejected = true;
    }
    assert.isTrue(earlyRefundRejected, "reclaim must wait for the delivery deadline");

    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    await advanceClockUntil(start + 30);
    let claimedRefundRejected = false;
    try {
      await program.methods
        .reclaimUndelivered()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: buyerAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } catch {
      claimedRefundRejected = true;
    }
    assert.isTrue(claimedRefundRejected, "a claimed milestone cannot be reclaimed");

    await setTenderFixture(tender, { claimedAt: new BN(0) });
    let wrongOwnerRejected = false;
    try {
      await program.methods
        .reclaimUndelivered()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: approverAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } catch {
      wrongOwnerRejected = true;
    }
    assert.isTrue(wrongOwnerRejected, "refund destination must belong to buyer");
  });

  it("keeps a delivery claim mutually exclusive with a later refund", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const start = await preparePendingTender(tender, { deliveryWindow: 30 });
    await program.methods
      .claimDelivery()
      .accountsPartial({ tender: tender.publicKey, winner: bidder.publicKey })
      .signers([bidder])
      .rpc();
    await advanceClockUntil(start + 30);
    let reclaimRejected = false;
    try {
      await program.methods
        .reclaimUndelivered()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: buyerAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } catch {
      reclaimRejected = true;
    }
    assert.isTrue(reclaimRejected, "once claimed, late refund remains unavailable");
  });

  it("prevents unapproved wallets from consuming bid slots", async () => {
    const tender = Keypair.generate();
    const unapproved = Keypair.generate();
    await fund(unapproved.publicKey);
    await initialize(tender);
    let rejected = false;
    try {
      await program.methods
        .commitBid(Array(32).fill(11))
        .accountsPartial({
          tender: tender.publicKey,
          bid: bidPda(tender.publicKey, unapproved.publicKey),
          approvedBidder: approvedBidderPda(
            tender.publicKey,
            unapproved.publicKey
          ),
          bidder: unapproved.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .signers([unapproved])
        .rpc();
    } catch {
      rejected = true;
    }
    assert.isTrue(rejected, "only buyer-approved bidders may consume a slot");
    const account = await program.account.tender.fetch(tender.publicKey);
    assert.equal(account.bidCount, 0);
  });

  it("rejects buyer-controlled registrar approval", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const candidate = Keypair.generate().publicKey;
    let rejected = false;
    try {
      await program.methods
        .approveBidder(candidate)
        .accountsPartial({
          tender: tender.publicKey,
          registrar: buyer.publicKey,
          approvedBidder: approvedBidderPda(tender.publicKey, candidate),
          systemProgram: SystemProgram.programId,
        })
        .signers([buyer])
        .rpc();
    } catch {
      rejected = true;
    }
    assert.isTrue(rejected, "the buyer must not act as the registrar");
    const account = await program.account.tender.fetch(tender.publicKey);
    assert.equal(account.approvedBidderCount, 1);
  });

  it("rejects using the buyer as the tender registrar", async () => {
    const tender = Keypair.generate();
    let rejected = false;
    try {
      await initialize(tender, 120, 120, buyer.publicKey);
    } catch {
      rejected = true;
    }
    assert.isTrue(rejected, "the registrar must differ from the buyer");
  });

  it("caps buyer-approved bidders at the registry size", async () => {
    const tender = Keypair.generate();
    await initialize(tender, 3600);
    let eleventhRejected = false;
    // initialize() already approves the default test bidder, leaving nine slots.
    for (let index = 0; index < 10; index++) {
      const candidate = Keypair.generate().publicKey;
      try {
        await program.methods
          .approveBidder(candidate)
          .accountsPartial({
            tender: tender.publicKey,
            registrar: registrar.publicKey,
            approvedBidder: approvedBidderPda(tender.publicKey, candidate),
            systemProgram: SystemProgram.programId,
          })
          .signers([registrar])
          .rpc();
      } catch {
        eleventhRejected = index === 9;
        if (index < 9)
          throw new Error(
            `approved bidder ${index + 1} was unexpectedly rejected`
          );
      }
    }
    assert.isTrue(
      eleventhRejected,
      "the eleventh approved wallet must be rejected"
    );
    const account = await program.account.tender.fetch(tender.publicKey);
    assert.equal(account.approvedBidderCount, 10);
  });

  it("finalizes ten revealed bids within the default transaction compute budget", async () => {
    const tender = Keypair.generate();
    await initialize(tender, 3600, 3600);
    const bidders = [bidder];
    for (let index = 1; index < 10; index++) {
      const nextBidder = Keypair.generate();
      bidders.push(nextBidder);
      await fund(nextBidder.publicKey);
      await program.methods
        .approveBidder(nextBidder.publicKey)
        .accountsPartial({
          tender: tender.publicKey,
          registrar: registrar.publicKey,
          approvedBidder: approvedBidderPda(tender.publicKey, nextBidder.publicKey),
          systemProgram: SystemProgram.programId,
        })
        .signers([registrar])
        .rpc();
    }

    for (const [index, bidderKeypair] of bidders.entries()) {
      await program.methods
        .commitBid(Array(32).fill(index + 1))
        .accountsPartial({
          tender: tender.publicKey,
          bid: bidPda(tender.publicKey, bidderKeypair.publicKey),
          approvedBidder: approvedBidderPda(tender.publicKey, bidderKeypair.publicKey),
          bidder: bidderKeypair.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .signers([bidderKeypair])
        .rpc();

      const bidAddress = bidPda(tender.publicKey, bidderKeypair.publicKey);
      const bidAccount = await program.account.bid.fetch(bidAddress);
      Object.assign(bidAccount, {
        revealed: true,
        revealedAmount: new BN(1_000_000 + index * 1000),
      });
      await setProgramAccountFixture(bidAddress, "bid", bidAccount);
    }

    const now = await chainTimestamp();
    await setTenderFixture(tender, { revealDeadline: new BN(now - 1) });
    const winnerAta = (
      await getOrCreateAssociatedTokenAccount(
        provider.connection,
        buyer,
        mint,
        bidder.publicKey
      )
    ).address;
    const signature = await program.methods
      .finalizeWinner()
      .accountsPartial({
        tender: tender.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        buyerTokenAccount: buyerAta,
        winnerTokenAccount: winnerAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts(
        bidders.map((bidderKeypair) => ({
          pubkey: bidPda(tender.publicKey, bidderKeypair.publicKey),
          isWritable: false,
          isSigner: false,
        }))
      )
      .rpc();

    const transaction = await provider.connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    const computeUnits = transaction?.meta?.computeUnitsConsumed;
    assert.isNumber(computeUnits, "the RPC should report compute consumption");
    console.log(`Ten-bid finalization used ${computeUnits} compute units.`);
    assert.isBelow(
      computeUnits!,
      200_000,
      "ten-bid finalization should fit the default per-instruction budget"
    );
    const finalized = await program.account.tender.fetch(tender.publicKey);
    assert.equal(finalized.winner.toBase58(), bidder.publicKey.toBase58());
    assert.equal(finalized.winningBidAmount.toString(), "1000000");
  });

  it("rejects a bidder trying to reveal before bidding closes", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    await program.methods
      .commitBid(Array(32).fill(8))
      .accountsPartial({
        tender: tender.publicKey,
        bid: bidPda(tender.publicKey, bidder.publicKey),
        approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
        bidder: bidder.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([bidder])
      .rpc();
    let rejected = false;
    try {
      await program.methods
        .revealBid(new BN(1), Buffer.alloc(0), Buffer.alloc(0))
        .accountsPartial({
          tender: tender.publicKey,
          bid: bidPda(tender.publicKey, bidder.publicKey),
          bidder: bidder.publicKey,
          zkVerifier: SystemProgram.programId,
        })
        .signers([bidder])
        .rpc();
    } catch {
      rejected = true;
    }
    assert.isTrue(
      rejected,
      "reveals must not be accepted before the bid deadline"
    );
  });

  it("rejects a bid submitted after the buyer's bid deadline", async () => {
    const tender = Keypair.generate();
    await initialize(tender, 30, 60);
    await advanceTestClock(2);
    let rejected = false;
    try {
      await program.methods
        .commitBid(Array(32).fill(5))
        .accountsPartial({
          tender: tender.publicKey,
          bid: bidPda(tender.publicKey, bidder.publicKey),
          approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
          bidder: bidder.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .signers([bidder])
        .rpc();
    } catch {
      rejected = true;
    }
    assert.isTrue(rejected, "late commitments must fail");
  });

  it("rejects permissionless finalization before reveal closes", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    let earlyRejected = false;
    try {
      await program.methods
        .finalizeWinner()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: buyerAta,
          winnerTokenAccount: bidderAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } catch {
      earlyRejected = true;
    }
    assert.isTrue(
      earlyRejected,
      "finalization must wait for the reveal deadline and complete bid set"
    );
  });

  it("lets a third party trigger ranking after reveal closes", async () => {
    const tender = Keypair.generate();
    assert.notEqual(
      provider.wallet.publicKey.toBase58(),
      buyer.publicKey.toBase58(),
      "the test transaction payer must not be the buyer"
    );
    await initialize(tender, 120, 60);
    await program.methods
      .commitBid(Array(32).fill(9))
      .accountsPartial({
        tender: tender.publicKey,
        bid: bidPda(tender.publicKey, bidder.publicKey),
        approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
        bidder: bidder.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([bidder])
      .rpc();
    await advanceTestClock(25);
    let rankingReached = false;
    try {
      await program.methods
        .finalizeWinner()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: buyerAta,
          winnerTokenAccount: bidderAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([
          {
            pubkey: bidPda(tender.publicKey, bidder.publicKey),
            isWritable: false,
            isSigner: false,
          },
        ])
        .rpc();
    } catch (err) {
      rankingReached = true;
      assert.include(
        String(err),
        "NoRevealedBids",
        "the caller should reach ranking rather than fail authorization"
      );
    }
    assert.isTrue(
      rankingReached,
      "the non-buyer caller should reach ranking after reveal closes"
    );
    await program.methods
      .cancelTender()
      .accountsPartial({
        tender: tender.publicKey,
        authority: buyer.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        buyerTokenAccount: buyerAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();
    const account = await program.account.tender.fetch(tender.publicKey);
    assert.ok(
      (account.status as any).cancelled,
      "refund is available after a reveal window with zero valid reveals"
    );
  });

  it("pins finalization refunds to a token account owned by the buyer", async () => {
    const tender = Keypair.generate();
    await initialize(tender, 120, 60);
    await program.methods
      .commitBid(Array(32).fill(13))
      .accountsPartial({
        tender: tender.publicKey,
        bid: bidPda(tender.publicKey, bidder.publicKey),
        approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
        bidder: bidder.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([bidder])
      .rpc();
    await advanceTestClock(25);
    let rejected = false;
    try {
      await program.methods
        .finalizeWinner()
        .accountsPartial({
          tender: tender.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: approverAta,
          winnerTokenAccount: bidderAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([
          {
            pubkey: bidPda(tender.publicKey, bidder.publicKey),
            isWritable: false,
            isSigner: false,
          },
        ])
        .rpc();
    } catch (err) {
      rejected = true;
      assert.include(String(err), "Unauthorized");
    }
    assert.isTrue(rejected, "refund destination must belong to the buyer");
  });

  it("rejects a reveal with an invalid witness after the reveal window opens", async () => {
    const tender = Keypair.generate();
    await initialize(tender, 120, 300);
    await program.methods
      .commitBid(Array(32).fill(10))
      .accountsPartial({
        tender: tender.publicKey,
        bid: bidPda(tender.publicKey, bidder.publicKey),
        approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
        bidder: bidder.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([bidder])
      .rpc();
    await advanceTestClock(9);
    let rejected = false;
    try {
      await program.methods
        .revealBid(new BN(1), Buffer.from([1]), Buffer.alloc(12 + 11 * 32))
        .accountsPartial({
          tender: tender.publicKey,
          bid: bidPda(tender.publicKey, bidder.publicKey),
          bidder: bidder.publicKey,
          zkVerifier: SystemProgram.programId,
        })
        .signers([bidder])
        .rpc();
    } catch {
      rejected = true;
    }
    assert.isTrue(
      rejected,
      "a reveal must prove the stored commitment and tender inputs"
    );
    const bid = await program.account.bid.fetch(
      bidPda(tender.publicKey, bidder.publicKey)
    );
    assert.isFalse(
      bid.revealed,
      "invalid proof attempts must not persist reveal state"
    );
  });

  it("refunds escrow to the buyer when cancelled", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    const beforeBalance = await getAccount(provider.connection, buyerAta);
    await program.methods
      .cancelTender()
      .accountsPartial({
        tender: tender.publicKey,
        authority: buyer.publicKey,
        tokenMint: mint,
        vaultAccount: vaultPda(tender.publicKey),
        buyerTokenAccount: buyerAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();
    const afterBalance = await getAccount(provider.connection, buyerAta);
    assert.equal(
      (BigInt(afterBalance.amount) - BigInt(beforeBalance.amount)).toString(),
      MAX_BUDGET.toString()
    );
    const account = await program.account.tender.fetch(tender.publicKey);
    assert.ok((account.status as any).cancelled);
  });

  it("blocks cancellation after bidding starts", async () => {
    const tender = Keypair.generate();
    await initialize(tender);
    await program.methods
      .commitBid(Array(32).fill(12))
      .accountsPartial({
        tender: tender.publicKey,
        bid: bidPda(tender.publicKey, bidder.publicKey),
        approvedBidder: approvedBidderPda(tender.publicKey, bidder.publicKey),
        bidder: bidder.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([bidder])
      .rpc();
    let rejected = false;
    try {
      await program.methods
        .cancelTender()
        .accountsPartial({
          tender: tender.publicKey,
          authority: buyer.publicKey,
          tokenMint: mint,
          vaultAccount: vaultPda(tender.publicKey),
          buyerTokenAccount: buyerAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([buyer])
        .rpc();
    } catch {
      rejected = true;
    }
    assert.isTrue(
      rejected,
      "buyer cannot cancel and reclaim funds after a bid is committed"
    );
  });
});
