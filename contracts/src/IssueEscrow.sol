// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @title IssueEscrow
/// @notice Holds a USDC bounty for a GitHub issue and pays it out when the
///         attester signs that a pull request fixing the issue was merged.
/// @dev    Amounts use the 6-decimal ERC-20 view of USDC. On Arc, USDC is also
///         the 18-decimal gas token; this contract never accepts msg.value so
///         the two can't be mixed up.
contract IssueEscrow is EIP712 {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Funded,
        Released,
        Refunded
    }

    struct Bounty {
        address funder;
        uint64 deadline;
        Status status;
        uint256 amount;
    }

    bytes32 public constant RELEASE_TYPEHASH =
        keccak256("Release(bytes32 bountyId,address worker,uint256 prNumber)");
    bytes32 public constant REFUND_TYPEHASH = keccak256("Refund(bytes32 bountyId)");

    IERC20 public immutable usdc;
    /// @notice The only key whose signature can release or refund before the deadline.
    address public immutable attester;

    mapping(bytes32 bountyId => Bounty) public bounties;

    event Funded(bytes32 indexed bountyId, address indexed funder, uint256 amount, uint64 deadline);
    event Released(bytes32 indexed bountyId, address indexed worker, uint256 prNumber, uint256 amount);
    event Refunded(bytes32 indexed bountyId, address indexed funder, uint256 amount);

    error AlreadyFunded();
    error NotFunded();
    error ZeroAmount();
    error ZeroAddress();
    error DeadlineInPast();
    error BadSignature();
    error DeadlineNotReached();
    error NotFunder();

    constructor(IERC20 usdc_, address attester_) EIP712("Journeyman IssueEscrow", "1") {
        if (address(usdc_) == address(0) || attester_ == address(0)) revert ZeroAddress();
        usdc = usdc_;
        attester = attester_;
    }

    /// @notice The id used for a bounty on `repo` (for example "octocat/hello") issue `issueNumber`.
    /// @dev    Pass the repo in lowercase. GitHub names are case-insensitive and the server
    ///         lowercases them, so "Octocat/Hello" here would give a different id.
    function bountyIdOf(string calldata repo, uint256 issueNumber) external pure returns (bytes32) {
        return keccak256(abi.encode(repo, issueNumber));
    }

    /// @notice Lock `amount` USDC from the caller as the bounty for `bountyId`.
    /// @param funder Who receives the money back on a refund. The caller may be a
    ///        relayer (the bounty server) funding on the payer's behalf.
    function fund(bytes32 bountyId, address funder, uint256 amount, uint64 deadline) external {
        if (bounties[bountyId].status != Status.None) revert AlreadyFunded();
        if (amount == 0) revert ZeroAmount();
        if (funder == address(0)) revert ZeroAddress();
        if (deadline <= block.timestamp) revert DeadlineInPast();

        bounties[bountyId] = Bounty({funder: funder, deadline: deadline, status: Status.Funded, amount: amount});
        usdc.safeTransferFrom(msg.sender, address(this), amount);

        emit Funded(bountyId, funder, amount, deadline);
    }

    /// @notice Pay the bounty to `worker`. Anyone may submit a valid attester signature,
    ///         so the worker can claim with its own wallet.
    function release(bytes32 bountyId, address worker, uint256 prNumber, bytes calldata signature) external {
        Bounty storage b = bounties[bountyId];
        if (b.status != Status.Funded) revert NotFunded();
        if (worker == address(0)) revert ZeroAddress();

        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(RELEASE_TYPEHASH, bountyId, worker, prNumber)));
        if (!_signedByAttester(digest, signature)) revert BadSignature();

        uint256 amount = b.amount;
        b.status = Status.Released;
        usdc.safeTransfer(worker, amount);

        emit Released(bountyId, worker, prNumber, amount);
    }

    /// @notice Return the bounty to the funder. Before the deadline this needs the
    ///         attester's refund signature (issue closed without a merge). After the
    ///         deadline the funder can call it alone with an empty signature, so a
    ///         dead server can't trap the money.
    function refund(bytes32 bountyId, bytes calldata signature) external {
        Bounty storage b = bounties[bountyId];
        if (b.status != Status.Funded) revert NotFunded();

        if (signature.length == 0) {
            if (msg.sender != b.funder) revert NotFunder();
            if (block.timestamp < b.deadline) revert DeadlineNotReached();
        } else {
            bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(REFUND_TYPEHASH, bountyId)));
            if (!_signedByAttester(digest, signature)) revert BadSignature();
        }

        uint256 amount = b.amount;
        address funder = b.funder;
        b.status = Status.Refunded;
        usdc.safeTransfer(funder, amount);

        emit Refunded(bountyId, funder, amount);
    }

    /// @dev A plain key signature is checked first, whatever code sits at the attester's
    ///      address. An EOA can carry code through an EIP-7702 delegation, and a helper
    ///      that branches on "has code" would then stop accepting the key's own signatures.
    ///      ERC-1271 is the fallback, so the attester can also be a multisig.
    function _signedByAttester(bytes32 digest, bytes calldata signature) internal view returns (bool) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err == ECDSA.RecoverError.NoError && recovered == attester) return true;
        return attester.code.length > 0 && SignatureChecker.isValidERC1271SignatureNow(attester, digest, signature);
    }

    /// @notice EIP-712 domain separator, exposed for off-chain signers and tests.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }
}
