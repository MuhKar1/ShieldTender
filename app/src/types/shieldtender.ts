/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/shieldtender.json`.
 */
export type Shieldtender = {
  "address": "6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q",
  "metadata": {
    "name": "shieldtender",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "approveBidder",
      "docs": [
        "Registrar (not the buyer) approves a bidder before the bid deadline."
      ],
      "discriminator": [
        63,
        174,
        21,
        178,
        172,
        136,
        32,
        125
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "registrar",
          "docs": [
            "The tender's independent registrar, not the buyer. Pays the PDA rent."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "tender"
          ]
        },
        {
          "name": "approvedBidder",
          "docs": [
            "One approval PDA per tender and wallet prevents duplicate list entries."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  112,
                  112,
                  114,
                  111,
                  118,
                  101,
                  100,
                  95,
                  98,
                  105,
                  100,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              },
              {
                "kind": "arg",
                "path": "bidder"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "bidder",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "approveMilestone",
      "docs": [
        "Collect configured multisig approvals and release 40%, then 60%."
      ],
      "discriminator": [
        145,
        85,
        92,
        60,
        50,
        130,
        219,
        106
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "tokenMint"
        },
        {
          "name": "vaultAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              }
            ]
          }
        },
        {
          "name": "winnerTokenAccount",
          "docs": [
            "The winner's token account recorded during permissionless finalization."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    },
    {
      "name": "cancelTender",
      "docs": [
        "Buyer cancels the tender and refunds the escrow (Active → Cancelled)."
      ],
      "discriminator": [
        34,
        47,
        225,
        64,
        53,
        85,
        110,
        37
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "tender"
          ]
        },
        {
          "name": "tokenMint"
        },
        {
          "name": "vaultAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              }
            ]
          }
        },
        {
          "name": "buyerTokenAccount",
          "docs": [
            "Buyer's token account that receives the refund."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    },
    {
      "name": "claimDelivery",
      "docs": [
        "Winner claims delivery of the current milestone before its deadline."
      ],
      "discriminator": [
        3,
        78,
        164,
        198,
        14,
        81,
        18,
        252
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "winner",
          "signer": true
        }
      ],
      "args": []
    },
    {
      "name": "commitBid",
      "docs": [
        "Supplier records one immutable sealed-bid commitment for this tender."
      ],
      "discriminator": [
        149,
        237,
        198,
        113,
        53,
        66,
        70,
        76
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "bid",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  105,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              },
              {
                "kind": "account",
                "path": "bidder"
              }
            ]
          }
        },
        {
          "name": "approvedBidder",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  112,
                  112,
                  114,
                  111,
                  118,
                  101,
                  100,
                  95,
                  98,
                  105,
                  100,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              },
              {
                "kind": "account",
                "path": "bidder"
              }
            ]
          }
        },
        {
          "name": "bidder",
          "writable": true,
          "signer": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "commitment",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "finalizeWinner",
      "docs": [
        "Anyone triggers ranking after the deadline; the program verifies every registered bid."
      ],
      "discriminator": [
        146,
        228,
        187,
        253,
        58,
        192,
        194,
        177
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "tokenMint"
        },
        {
          "name": "vaultAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              }
            ]
          }
        },
        {
          "name": "buyerTokenAccount",
          "writable": true
        },
        {
          "name": "winnerTokenAccount",
          "docs": [
            "The selected account is checked against the lowest revealed bidder at runtime."
          ],
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    },
    {
      "name": "initializeTender",
      "docs": [
        "Lock the buyer's `max_budget` into the escrow vault and open the tender."
      ],
      "discriminator": [
        209,
        239,
        55,
        105,
        195,
        125,
        42,
        9
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true,
          "signer": true
        },
        {
          "name": "authority",
          "docs": [
            "The buyer funding the escrow."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "tokenMint",
          "docs": [
            "SPL token mint the escrow is denominated in."
          ]
        },
        {
          "name": "buyerTokenAccount",
          "docs": [
            "Buyer's token account holding the funds to lock."
          ],
          "writable": true
        },
        {
          "name": "vaultAccount",
          "docs": [
            "Escrow vault token account PDA. Owned by itself (the PDA) so only the",
            "program can authorize transfers out of it."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              }
            ]
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "maxBudget",
          "type": "u64"
        },
        {
          "name": "registrar",
          "type": "pubkey"
        },
        {
          "name": "regulatorPubKeyX",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "regulatorPubKeyY",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "approvers",
          "type": {
            "vec": "pubkey"
          }
        },
        {
          "name": "approvalThreshold",
          "type": "u8"
        },
        {
          "name": "bidDeadline",
          "type": "i64"
        },
        {
          "name": "revealDeadline",
          "type": "i64"
        },
        {
          "name": "deliveryWindow",
          "type": "i64"
        },
        {
          "name": "reviewWindow",
          "type": "i64"
        },
        {
          "name": "title",
          "type": "string"
        },
        {
          "name": "description",
          "type": "string"
        }
      ]
    },
    {
      "name": "reclaimUndelivered",
      "docs": [
        "Anyone refunds unreleased escrow if the winner does not claim delivery in time."
      ],
      "discriminator": [
        202,
        147,
        227,
        196,
        190,
        159,
        50,
        4
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "tokenMint"
        },
        {
          "name": "vaultAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              }
            ]
          }
        },
        {
          "name": "buyerTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    },
    {
      "name": "releaseAfterReview",
      "docs": [
        "Anyone releases the current tranche once the review window passes with no approver action."
      ],
      "discriminator": [
        166,
        250,
        3,
        104,
        87,
        93,
        133,
        142
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "tokenMint"
        },
        {
          "name": "vaultAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              }
            ]
          }
        },
        {
          "name": "winnerTokenAccount",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    },
    {
      "name": "revealBid",
      "docs": [
        "Bidder reveals after the close time using a proof tied to the original commitment."
      ],
      "discriminator": [
        48,
        73,
        28,
        255,
        202,
        126,
        236,
        196
      ],
      "accounts": [
        {
          "name": "tender",
          "writable": true
        },
        {
          "name": "bid",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  105,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "tender"
              },
              {
                "kind": "account",
                "path": "bidder"
              }
            ]
          }
        },
        {
          "name": "bidder",
          "signer": true
        },
        {
          "name": "zkVerifier",
          "address": "84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "proof",
          "type": "bytes"
        },
        {
          "name": "publicWitness",
          "type": "bytes"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "approvedBidder",
      "discriminator": [
        41,
        136,
        97,
        24,
        75,
        53,
        151,
        239
      ]
    },
    {
      "name": "bid",
      "discriminator": [
        143,
        246,
        48,
        245,
        42,
        145,
        180,
        88
      ]
    },
    {
      "name": "tender",
      "discriminator": [
        168,
        234,
        132,
        162,
        99,
        159,
        184,
        91
      ]
    }
  ],
  "events": [
    {
      "name": "bidRevealed",
      "discriminator": [
        227,
        144,
        125,
        229,
        28,
        109,
        18,
        209
      ]
    },
    {
      "name": "deliveryClaimed",
      "discriminator": [
        249,
        14,
        56,
        194,
        191,
        68,
        195,
        57
      ]
    },
    {
      "name": "deliveryDefaulted",
      "discriminator": [
        195,
        8,
        219,
        42,
        90,
        92,
        216,
        56
      ]
    },
    {
      "name": "milestoneApprovalRecorded",
      "discriminator": [
        153,
        188,
        210,
        39,
        115,
        246,
        9,
        39
      ]
    },
    {
      "name": "milestoneApproved",
      "discriminator": [
        40,
        109,
        159,
        144,
        169,
        230,
        35,
        229
      ]
    },
    {
      "name": "tenderCancelled",
      "discriminator": [
        231,
        156,
        105,
        169,
        230,
        231,
        53,
        171
      ]
    },
    {
      "name": "tenderInitialized",
      "discriminator": [
        115,
        247,
        110,
        124,
        91,
        75,
        101,
        239
      ]
    },
    {
      "name": "winnerRevealed",
      "discriminator": [
        89,
        83,
        8,
        216,
        218,
        17,
        22,
        7
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidState",
      "msg": "The tender is not in the correct state for this operation."
    },
    {
      "code": 6001,
      "name": "unauthorized",
      "msg": "Unauthorized action."
    },
    {
      "code": 6002,
      "name": "invalidBudget",
      "msg": "The maximum budget must be greater than zero."
    },
    {
      "code": 6003,
      "name": "invalidMint",
      "msg": "The provided mint does not match the tender's mint."
    },
    {
      "code": 6004,
      "name": "invalidWinnerTokenAccount",
      "msg": "The provided token account is not owned by the selected winner."
    },
    {
      "code": 6005,
      "name": "invalidProof",
      "msg": "The Sunspot proof or public witness is invalid for this tender."
    },
    {
      "code": 6006,
      "name": "invalidCommitment",
      "msg": "The sealed bid commitment must be nonzero."
    },
    {
      "code": 6007,
      "name": "invalidMultisig",
      "msg": "The tender multisig configuration is invalid."
    },
    {
      "code": 6008,
      "name": "invalidApproval",
      "msg": "This signer is not an authorized approver or has already approved this milestone."
    },
    {
      "code": 6009,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow while calculating a payout."
    },
    {
      "code": 6010,
      "name": "invalidDeadline",
      "msg": "The bid or reveal deadline is invalid for this operation."
    },
    {
      "code": 6011,
      "name": "tooManyBids",
      "msg": "The maximum number of bids for this tender has been reached."
    },
    {
      "code": 6012,
      "name": "incompleteBidSet",
      "msg": "Bid accounts do not match the complete committed-bid registry."
    },
    {
      "code": 6013,
      "name": "noRevealedBids",
      "msg": "No valid revealed bids are available for ranking."
    },
    {
      "code": 6014,
      "name": "bidderNotApproved",
      "msg": "This wallet is not on the registrar-approved bidder list."
    },
    {
      "code": 6015,
      "name": "invalidRegistrar",
      "msg": "The registrar must be a non-default key that is not the buyer."
    },
    {
      "code": 6016,
      "name": "invalidWindow",
      "msg": "Delivery and review windows must be greater than zero."
    },
    {
      "code": 6017,
      "name": "unsupportedTokenProgram",
      "msg": "Only the classic SPL Token program is supported for escrow mints."
    },
    {
      "code": 6018,
      "name": "invalidTenderMetadata",
      "msg": "Tender title and description are required and must fit within their byte limits."
    }
  ],
  "types": [
    {
      "name": "approvedBidder",
      "docs": [
        "Registrar-approved wallet record. A PDA per bidder avoids growing Tender's",
        "account-validation stack while keeping approval explicit and unique."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "bidder",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "bid",
      "docs": [
        "One immutable sealed-bid commitment per supplier and tender."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "bidder",
            "type": "pubkey"
          },
          {
            "name": "commitment",
            "docs": [
              "BN254 field value encoded big-endian, matching Sunspot public witnesses."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "revealedAmount",
            "type": "u64"
          },
          {
            "name": "revealed",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "bidRevealed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "bidder",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "deliveryClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "winner",
            "type": "pubkey"
          },
          {
            "name": "milestone",
            "type": "u8"
          },
          {
            "name": "claimedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "deliveryDefaulted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "milestone",
            "type": "u8"
          },
          {
            "name": "refunded",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "milestoneApprovalRecorded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "milestone",
            "type": "u8"
          },
          {
            "name": "approvals",
            "type": "u8"
          },
          {
            "name": "threshold",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "milestoneApproved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "winner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "tender",
      "docs": [
        "On-chain escrow record. Buyer funds are locked in a token vault PDA while the",
        "tender is `Active` and released in two multisig-approved milestones after",
        "winner selection, or refunded by `cancel_tender` while still Active."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "docs": [
              "The buyer (procuring entity) who funded the escrow and controls the workflow."
            ],
            "type": "pubkey"
          },
          {
            "name": "registrar",
            "docs": [
              "Independent registrar that approves eligible bidder wallets."
            ],
            "type": "pubkey"
          },
          {
            "name": "tokenMint",
            "docs": [
              "The SPL token mint the escrow is denominated in."
            ],
            "type": "pubkey"
          },
          {
            "name": "maxBudget",
            "docs": [
              "Maximum locked budget; also the upper bound enforced by the Noir circuit."
            ],
            "type": "u64"
          },
          {
            "name": "bidDeadline",
            "docs": [
              "Buyer-set Unix timestamp after which commitments close and bids may reveal."
            ],
            "type": "i64"
          },
          {
            "name": "revealDeadline",
            "docs": [
              "Buyer-set cutoff after which anyone may finalize the ranking."
            ],
            "type": "i64"
          },
          {
            "name": "status",
            "docs": [
              "Current stage of the two-stage escrow state machine."
            ],
            "type": {
              "defined": {
                "name": "tenderStatus"
              }
            }
          },
          {
            "name": "regulatorPubKeyX",
            "docs": [
              "Regulator public key (x coordinate) used to verify supplier pre-qualification."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "regulatorPubKeyY",
            "docs": [
              "Regulator public key (y coordinate)."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "winner",
            "docs": [
              "Lowest valid revealed bidder, set by permissionless finalization."
            ],
            "type": "pubkey"
          },
          {
            "name": "winnerTokenAccount",
            "docs": [
              "Winner token account set during permissionless finalization."
            ],
            "type": "pubkey"
          },
          {
            "name": "winningBidAmount",
            "type": "u64"
          },
          {
            "name": "bidders",
            "docs": [
              "Complete bounded participant registry checked when finalizing the winner."
            ],
            "type": {
              "array": [
                "pubkey",
                10
              ]
            }
          },
          {
            "name": "bidCount",
            "type": "u8"
          },
          {
            "name": "approvedBidderCount",
            "type": "u8"
          },
          {
            "name": "revealedCount",
            "docs": [
              "Count of bids whose commitment opening and proof passed reveal validation."
            ],
            "type": "u8"
          },
          {
            "name": "approvers",
            "docs": [
              "Multisig approvers configured by the buyer at tender creation (max 5)."
            ],
            "type": {
              "array": [
                "pubkey",
                5
              ]
            }
          },
          {
            "name": "approverCount",
            "type": "u8"
          },
          {
            "name": "approvalThreshold",
            "type": "u8"
          },
          {
            "name": "milestone",
            "docs": [
              "0 before milestone 1, 1 while milestone 2 is pending, 2 after completion."
            ],
            "type": "u8"
          },
          {
            "name": "approvalBitmap",
            "docs": [
              "Approver bits recorded for the currently pending milestone."
            ],
            "type": "u8"
          },
          {
            "name": "deliveryWindow",
            "docs": [
              "Seconds the winner has to claim delivery for each milestone."
            ],
            "type": "i64"
          },
          {
            "name": "reviewWindow",
            "docs": [
              "Seconds approvers have to act after a delivery claim before anyone can release payment."
            ],
            "type": "i64"
          },
          {
            "name": "milestoneStartedAt",
            "docs": [
              "Start of the current milestone's delivery window."
            ],
            "type": "i64"
          },
          {
            "name": "claimedAt",
            "docs": [
              "Time the winner claimed delivery for the current milestone; zero means no claim."
            ],
            "type": "i64"
          },
          {
            "name": "vaultBump",
            "docs": [
              "Bump seed of the vault token account PDA."
            ],
            "type": "u8"
          },
          {
            "name": "title",
            "docs": [
              "Human-readable tender name shown to buyers and prospective bidders."
            ],
            "type": "string"
          },
          {
            "name": "description",
            "docs": [
              "Public scope and requirements for the work being procured."
            ],
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "tenderCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "refunded",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "tenderInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "maxBudget",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "tenderStatus",
      "docs": [
        "Lifecycle of a tender escrow:",
        "",
        "```text",
        "Active ──finalize_winner──▶ PendingDelivery ──approve_milestone ×2──▶ Completed",
        "│",
        "└──────────cancel_tender (refund to buyer)───────────────────▶ Cancelled",
        "PendingDelivery ──reclaim_undelivered──▶ Defaulted",
        "```"
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "active"
          },
          {
            "name": "pendingDelivery"
          },
          {
            "name": "completed"
          },
          {
            "name": "cancelled"
          },
          {
            "name": "defaulted"
          }
        ]
      }
    },
    {
      "name": "winnerRevealed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tender",
            "type": "pubkey"
          },
          {
            "name": "winner",
            "type": "pubkey"
          },
          {
            "name": "winningBidAmount",
            "type": "u64"
          },
          {
            "name": "refunded",
            "type": "u64"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "vaultSeed",
      "docs": [
        "Seed for the escrow vault token account PDA.",
        "",
        "The vault is derived as `[VAULT_SEED, tender.key()]`, so every tender owns a",
        "unique, deterministic token account that only the program can authorize."
      ],
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    }
  ]
};
