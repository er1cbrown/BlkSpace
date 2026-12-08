// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice BI9 skeleton (NOT DEPLOYED). Separate Ethereum ERC-20 treasury/book token.
/// NOT BKSPC settlement. Does NOT accept/mint from WeixBucks. Deploy only after counsel/audit.
contract BI9 {
    string public constant name = "BLACKINCCOIN";
    string public constant symbol = "BI9";
    uint8 public constant decimals = 18;

    uint256 public totalSupply;
    uint256 public immutable cap; // set to 0 until a real issuance plan is approved
    address public owner;
    address public minter; // unset (address(0)) by default

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event MinterSet(address indexed minter);

    error CapExceeded();
    error NotMinter();
    error NotOwner();
    error ZeroAddress();

    constructor(uint256 cap_) {
        owner = msg.sender;
        cap = cap_; // launch skeleton: deploy with cap_ = 0
    }

    function setMinter(address minter_) external {
        if (msg.sender != owner) revert NotOwner();
        minter = minter_;
        emit MinterSet(minter_);
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != minter || minter == address(0)) revert NotMinter();
        if (to == address(0)) revert ZeroAddress();
        if (totalSupply + amount > cap) revert CapExceeded();
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        return _transfer(msg.sender, to, amount);
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) {
            require(a >= amount, "allowance");
            allowance[from][msg.sender] = a - amount;
        }
        return _transfer(from, to, amount);
    }

    function _transfer(address from, address to, uint256 amount) internal returns (bool) {
        if (to == address(0)) revert ZeroAddress();
        uint256 b = balanceOf[from];
        require(b >= amount, "balance");
        unchecked {
            balanceOf[from] = b - amount;
            balanceOf[to] += amount;
        }
        emit Transfer(from, to, amount);
        return true;
    }
}
