//! REAP capped-permission contract.
//!
//! This is the on-chain mirror of the caps the owner sets in the Node
//! server (`src/policy.js`). The server still makes the day-to-day
//! decisions off-chain; this contract is the place a judge (or the owner)
//! can check that the agent's harvests stay inside limits anyone can
//! read from chain state.
//!
//! Units and proceeds are in stroops (10_000_000 stroops = 1 unit / 1 XLM),
//! the same convention Stellar uses everywhere. Percentages are in basis
//! points: 15% = 1500 bps.
//!
//! Testnet only. There is no mainnet configuration anywhere in here —
//! deploy it with `stellar contract deploy --network testnet`.

#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, Symbol};

/// The owner's caps, as stored on chain. `owner` and `agent` never change
/// after `init`; everything else can be updated with `set_caps`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Caps {
    pub owner: Address,
    pub agent: Address,
    pub enabled: bool,
    pub threshold_bps: u32,
    pub max_units: i128,
    pub max_proceeds: i128,
    pub cooldown_secs: u64,
}

#[contracttype]
enum DataKey {
    Caps,
    LastHarvest,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Disabled = 3,
    BelowThreshold = 4,
    ExceedsMaxUnits = 5,
    ExceedsMaxProceeds = 6,
    CooldownActive = 7,
    InvalidThreshold = 8,
    InvalidMaxUnits = 9,
    InvalidMaxProceeds = 10,
    InvalidCooldown = 11,
    InvalidUnits = 12,
    InvalidProceeds = 13,
}

// Same bounds as POLICY_LIMITS in src/policy.js, expressed in the units
// this contract works in. If you change one, change the other.
const MIN_THRESHOLD_BPS: u32 = 100; // 1%
const MAX_THRESHOLD_BPS: u32 = 5000; // 50%
const MIN_UNITS_STROOPS: i128 = 100; // 0.00001 units
const MAX_UNITS_STROOPS: i128 = 100_000_000_000; // 10_000 units
const MIN_PROCEEDS_STROOPS: i128 = 100; // 0.00001 XLM
const MAX_PROCEEDS_STROOPS: i128 = 10_000_000_000_000; // 1_000_000 XLM
const MAX_COOLDOWN_SECS: u64 = 604_800; // 10_080 minutes = 7 days

fn validate_ranges(
    threshold_bps: u32,
    max_units: i128,
    max_proceeds: i128,
    cooldown_secs: u64,
) -> Result<(), Error> {
    if !(MIN_THRESHOLD_BPS..=MAX_THRESHOLD_BPS).contains(&threshold_bps) {
        return Err(Error::InvalidThreshold);
    }
    if !(MIN_UNITS_STROOPS..=MAX_UNITS_STROOPS).contains(&max_units) {
        return Err(Error::InvalidMaxUnits);
    }
    if !(MIN_PROCEEDS_STROOPS..=MAX_PROCEEDS_STROOPS).contains(&max_proceeds) {
        return Err(Error::InvalidMaxProceeds);
    }
    if cooldown_secs > MAX_COOLDOWN_SECS {
        return Err(Error::InvalidCooldown);
    }
    Ok(())
}

fn load_caps(env: &Env) -> Result<Caps, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Caps)
        .ok_or(Error::NotInitialized)
}

#[contract]
pub struct ReapCaps;

#[contractimpl]
impl ReapCaps {
    /// Set the owner, the agent, and the opening caps. Only the first
    /// call counts — after that the contract is sealed and `set_caps`
    /// is the only way to change the limits.
    pub fn init(
        env: Env,
        owner: Address,
        agent: Address,
        threshold_bps: u32,
        max_units: i128,
        max_proceeds: i128,
        cooldown_secs: u64,
    ) -> Result<(), Error> {
        owner.require_auth();
        if env.storage().instance().has(&DataKey::Caps) {
            return Err(Error::AlreadyInitialized);
        }
        validate_ranges(threshold_bps, max_units, max_proceeds, cooldown_secs)?;
        env.storage().instance().set(
            &DataKey::Caps,
            &Caps {
                owner,
                agent,
                enabled: true,
                threshold_bps,
                max_units,
                max_proceeds,
                cooldown_secs,
            },
        );
        Ok(())
    }

    /// Owner-only update of the caps. The owner and agent addresses
    /// themselves are fixed at init, on purpose.
    pub fn set_caps(
        env: Env,
        enabled: bool,
        threshold_bps: u32,
        max_units: i128,
        max_proceeds: i128,
        cooldown_secs: u64,
    ) -> Result<(), Error> {
        let mut caps = load_caps(&env)?;
        caps.owner.require_auth();
        validate_ranges(threshold_bps, max_units, max_proceeds, cooldown_secs)?;
        caps.enabled = enabled;
        caps.threshold_bps = threshold_bps;
        caps.max_units = max_units;
        caps.max_proceeds = max_proceeds;
        caps.cooldown_secs = cooldown_secs;
        env.storage().instance().set(&DataKey::Caps, &caps);
        Ok(())
    }

    /// The gate the agent calls before every harvest. Returns `Ok(true)`
    /// only when every cap passes, and stamps the ledger time of this
    /// harvest so the cooldown is enforced on chain too. A failed check
    /// returns a named error rather than a silent `false`, so a judge
    /// can tell exactly which limit stopped the run.
    pub fn authorize_harvest(
        env: Env,
        units: i128,
        proceeds: i128,
        drawdown_bps: u32,
    ) -> Result<bool, Error> {
        let caps = load_caps(&env)?;
        caps.agent.require_auth();

        if !caps.enabled {
            return Err(Error::Disabled);
        }
        if units <= 0 {
            return Err(Error::InvalidUnits);
        }
        if proceeds <= 0 {
            return Err(Error::InvalidProceeds);
        }
        if drawdown_bps < caps.threshold_bps {
            return Err(Error::BelowThreshold);
        }
        if units > caps.max_units {
            return Err(Error::ExceedsMaxUnits);
        }
        if proceeds > caps.max_proceeds {
            return Err(Error::ExceedsMaxProceeds);
        }
        let now = env.ledger().timestamp();
        if let Some(last) = env
            .storage()
            .instance()
            .get::<_, u64>(&DataKey::LastHarvest)
        {
            if now < last.saturating_add(caps.cooldown_secs) {
                return Err(Error::CooldownActive);
            }
        }

        env.storage().instance().set(&DataKey::LastHarvest, &now);
        let topic: (Symbol,) = (Symbol::new(&env, "harvest"),);
        env.events().publish(topic, (units, proceeds, drawdown_bps, now));
        Ok(true)
    }

    /// Read the caps currently in force. Handy for the server and for
    /// anyone verifying the limits from the explorer.
    pub fn get_caps(env: Env) -> Result<Caps, Error> {
        load_caps(&env)
    }

    /// Ledger timestamp of the last authorized harvest, or `None` if the
    /// agent has never been authorized yet.
    pub fn last_harvest(env: Env) -> Option<u64> {
        env.storage().instance().get(&DataKey::LastHarvest)
    }
}

#[cfg(test)]
mod test;
