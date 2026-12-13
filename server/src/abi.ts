import { parseAbi } from "viem";

export const escrowAbi = parseAbi([
  "function fund(bytes32 bountyId, address funder, uint256 amount, uint64 deadline)",
  "function release(bytes32 bountyId, address worker, uint256 prNumber, bytes signature)",
  "function refund(bytes32 bountyId, bytes signature)",
  "function bounties(bytes32 bountyId) view returns (address funder, uint64 deadline, uint8 status, uint256 amount)",
  "function attester() view returns (address)",
  "function usdc() view returns (address)",
  "event Funded(bytes32 indexed bountyId, address indexed funder, uint256 amount, uint64 deadline)",
  "event Released(bytes32 indexed bountyId, address indexed worker, uint256 prNumber, uint256 amount)",
  "event Refunded(bytes32 indexed bountyId, address indexed funder, uint256 amount)",
]);

export const usdcAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function mint(address to, uint256 amount)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
]);
