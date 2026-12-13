import type { LocalAccount } from "viem";

/**
 * The attester turns "GitHub says this PR was merged" into something the
 * contract can check. It only signs. It never holds funds or sends transactions.
 */
export class Attester {
  constructor(
    private readonly account: LocalAccount,
    private readonly chainId: number,
    private readonly escrow: `0x${string}`,
  ) {}

  get address() {
    return this.account.address;
  }

  private get domain() {
    return { name: "Journeyman IssueEscrow", version: "1", chainId: this.chainId, verifyingContract: this.escrow } as const;
  }

  signRelease(bountyId: `0x${string}`, worker: `0x${string}`, prNumber: number) {
    return this.account.signTypedData({
      domain: this.domain,
      types: {
        Release: [
          { name: "bountyId", type: "bytes32" },
          { name: "worker", type: "address" },
          { name: "prNumber", type: "uint256" },
        ],
      },
      primaryType: "Release",
      message: { bountyId, worker, prNumber: BigInt(prNumber) },
    });
  }

  signRefund(bountyId: `0x${string}`) {
    return this.account.signTypedData({
      domain: this.domain,
      types: { Refund: [{ name: "bountyId", type: "bytes32" }] },
      primaryType: "Refund",
      message: { bountyId },
    });
  }
}
