// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Stream
/// @notice Pays USDC to a recipient linearly over time. The sender can cancel: the recipient
///         keeps what has vested and the sender gets the rest back.
contract Stream {
    using SafeERC20 for IERC20;

    struct Data {
        address sender;
        address recipient;
        uint256 deposit;
        uint256 withdrawn;
        uint64 start;
        uint64 end;
        bool canceled;
    }

    IERC20 public immutable usdc;
    Data[] public streams;

    error BadStream();
    error BadWindow();
    error NotRecipient();
    error NotSender();
    error Canceled();
    error NothingVested();

    constructor(IERC20 usdc_) {
        usdc = usdc_;
    }

    function create(address recipient, uint256 deposit, uint64 start, uint64 end) external returns (uint256 id) {
        if (recipient == address(0) || deposit == 0) revert BadStream();
        streams.push(Data(msg.sender, recipient, deposit, 0, start, end, false));
        usdc.safeTransferFrom(msg.sender, address(this), deposit);
        return streams.length - 1;
    }

    /// @notice How much of the deposit has vested by now.
    function vested(uint256 id) public view returns (uint256) {
        Data storage s = streams[id];
        if (block.timestamp <= s.start) return 0;
        return (s.deposit * (block.timestamp - s.start)) / (s.end - s.start);
    }

    function withdraw(uint256 id) external returns (uint256 amount) {
        Data storage s = streams[id];
        if (msg.sender != s.recipient) revert NotRecipient();
        if (s.canceled) revert Canceled();
        amount = vested(id) - s.withdrawn;
        if (amount == 0) revert NothingVested();
        s.withdrawn += amount;
        usdc.safeTransfer(s.recipient, amount);
    }

    function cancel(uint256 id) external {
        Data storage s = streams[id];
        if (msg.sender != s.sender) revert NotSender();
        if (s.canceled) revert Canceled();
        uint256 earned = vested(id);
        uint256 owed = earned - s.withdrawn;
        uint256 refund = s.deposit - s.withdrawn;
        s.canceled = true;
        s.withdrawn = earned;
        if (owed > 0) usdc.safeTransfer(s.recipient, owed);
        if (refund > 0) usdc.safeTransfer(s.sender, refund);
    }
}
