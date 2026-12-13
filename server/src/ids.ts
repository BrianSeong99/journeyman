import { encodeAbiParameters, keccak256, parseUnits, formatUnits } from "viem";

/**
 * Mirrors IssueEscrow.bountyIdOf: keccak256(abi.encode(repo, issueNumber)).
 * The repo is lowercased first because GitHub treats "Owner/Repo" and "owner/repo"
 * as the same repository, and they must map to the same bounty.
 */
export function bountyIdOf(repo: string, issue: number): `0x${string}` {
  return keccak256(encodeAbiParameters([{ type: "string" }, { type: "uint256" }], [repo.toLowerCase(), BigInt(issue)]));
}

/** USDC as an ERC-20 has 6 decimals, on Arc too (the 18-decimal view is gas only). */
export const USDC_DECIMALS = 6;
export const toBaseUnits = (usdc: string) => parseUnits(usdc, USDC_DECIMALS);
export const fromBaseUnits = (units: bigint) => formatUnits(units, USDC_DECIMALS);
