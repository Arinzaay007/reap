use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events, Ledger, MockAuth, MockAuthInvoke},
    vec, Env, IntoVal,
};

// The defaults below mirror src/policy.js: 15% threshold, 100 units,
// 50 XLM proceeds, 60 minute cooldown — in stroops and basis points.
const THRESHOLD_BPS: u32 = 1500;
const MAX_UNITS: i128 = 1_000_000_000; // 100 units
const MAX_PROCEEDS: i128 = 500_000_000; // 50 XLM
const COOLDOWN_SECS: u64 = 3600;

fn setup(env: &Env) -> (ReapCapsClient<'_>, Address, Address) {
    env.mock_all_auths();
    let contract_id = env.register(ReapCaps, ());
    let client = ReapCapsClient::new(env, &contract_id);
    let owner = Address::generate(env);
    let agent = Address::generate(env);
    client.init(&owner, &agent, &THRESHOLD_BPS, &MAX_UNITS, &MAX_PROCEEDS, &COOLDOWN_SECS);
    (client, owner, agent)
}

#[test]
fn happy_path_authorizes_and_records_the_harvest() {
    let env = Env::default();
    let (client, owner, agent) = setup(&env);

    let caps = client.get_caps();
    assert_eq!(caps.owner, owner);
    assert_eq!(caps.agent, agent);
    assert!(caps.enabled);
    assert_eq!(caps.threshold_bps, THRESHOLD_BPS);
    assert_eq!(caps.max_units, MAX_UNITS);
    assert_eq!(caps.max_proceeds, MAX_PROCEEDS);
    assert_eq!(caps.cooldown_secs, COOLDOWN_SECS);
    assert_eq!(client.last_harvest(), None);

    // Exactly at the threshold counts (drawdown >= threshold).
    assert!(client.authorize_harvest(&MAX_UNITS, &MAX_PROCEEDS, &THRESHOLD_BPS));
    // One harvest event, with the run's numbers in it. Read events before
    // any further call: events().all() reflects the last invocation.
    assert_eq!(env.events().all().len(), 1);
    assert_eq!(client.last_harvest(), Some(0));
}

#[test]
fn below_threshold_is_rejected() {
    let env = Env::default();
    let (client, _, _) = setup(&env);
    assert_eq!(
        client.try_authorize_harvest(&MAX_UNITS, &MAX_PROCEEDS, &(THRESHOLD_BPS - 1)),
        Err(Ok(Error::BelowThreshold))
    );
    assert_eq!(client.last_harvest(), None);
}

#[test]
fn over_max_units_is_rejected() {
    let env = Env::default();
    let (client, _, _) = setup(&env);
    assert_eq!(
        client.try_authorize_harvest(&(MAX_UNITS + 1), &MAX_PROCEEDS, &THRESHOLD_BPS),
        Err(Ok(Error::ExceedsMaxUnits))
    );
}

#[test]
fn over_max_proceeds_is_rejected() {
    let env = Env::default();
    let (client, _, _) = setup(&env);
    assert_eq!(
        client.try_authorize_harvest(&MAX_UNITS, &(MAX_PROCEEDS + 1), &THRESHOLD_BPS),
        Err(Ok(Error::ExceedsMaxProceeds))
    );
}

#[test]
fn cooldown_blocks_a_second_harvest_until_it_elapses() {
    let env = Env::default();
    let (client, _, _) = setup(&env);
    assert!(client.authorize_harvest(&MAX_UNITS, &MAX_PROCEEDS, &THRESHOLD_BPS));

    env.ledger().set_timestamp(COOLDOWN_SECS - 1);
    assert_eq!(
        client.try_authorize_harvest(&MAX_UNITS, &MAX_PROCEEDS, &THRESHOLD_BPS),
        Err(Ok(Error::CooldownActive))
    );

    env.ledger().set_timestamp(COOLDOWN_SECS);
    assert!(client.authorize_harvest(&MAX_UNITS, &MAX_PROCEEDS, &THRESHOLD_BPS));
    assert_eq!(client.last_harvest(), Some(COOLDOWN_SECS));
}

#[test]
fn disabled_contract_rejects_every_harvest() {
    let env = Env::default();
    let (client, _, _) = setup(&env);
    client.set_caps(&false, &THRESHOLD_BPS, &MAX_UNITS, &MAX_PROCEEDS, &COOLDOWN_SECS);
    assert_eq!(
        client.try_authorize_harvest(&MAX_UNITS, &MAX_PROCEEDS, &THRESHOLD_BPS),
        Err(Ok(Error::Disabled))
    );
}

#[test]
fn set_caps_updates_the_limits() {
    let env = Env::default();
    let (client, _, _) = setup(&env);
    client.set_caps(&true, &1000, &2_000_000_000, &1_000_000_000, &60);
    let caps = client.get_caps();
    assert_eq!(caps.threshold_bps, 1000);
    assert_eq!(caps.max_units, 2_000_000_000);
    assert_eq!(caps.cooldown_secs, 60);
}

#[test]
fn set_caps_validates_the_same_ranges_as_policy_js() {
    let env = Env::default();
    let (client, _, _) = setup(&env);
    // 99% threshold is above the 50% cap.
    assert_eq!(
        client.try_set_caps(&true, &9900, &MAX_UNITS, &MAX_PROCEEDS, &COOLDOWN_SECS),
        Err(Ok(Error::InvalidThreshold))
    );
    // A 7-day-and-a-second cooldown is too long.
    assert_eq!(
        client.try_set_caps(&true, &THRESHOLD_BPS, &MAX_UNITS, &MAX_PROCEEDS, &(604_800 + 1)),
        Err(Ok(Error::InvalidCooldown))
    );
    // Zero units / proceeds are not sensible caps.
    assert_eq!(
        client.try_set_caps(&true, &THRESHOLD_BPS, &0, &MAX_PROCEEDS, &COOLDOWN_SECS),
        Err(Ok(Error::InvalidMaxUnits))
    );
    assert_eq!(
        client.try_set_caps(&true, &THRESHOLD_BPS, &MAX_UNITS, &0, &COOLDOWN_SECS),
        Err(Ok(Error::InvalidMaxProceeds))
    );
}

#[test]
fn second_init_is_rejected() {
    let env = Env::default();
    let (client, owner, agent) = setup(&env);
    assert_eq!(
        client.try_init(&owner, &agent, &THRESHOLD_BPS, &MAX_UNITS, &MAX_PROCEEDS, &COOLDOWN_SECS),
        Err(Ok(Error::AlreadyInitialized))
    );
}

#[test]
#[should_panic]
fn non_owner_cannot_call_set_caps() {
    // Only the owner is authorized for init; with no auths left, the
    // require_auth inside set_caps has to stop a stranger.
    let env = Env::default();
    let contract_id = env.register(ReapCaps, ());
    let client = ReapCapsClient::new(&env, &contract_id);
    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    env.set_auths(&[MockAuth {
        address: &owner,
        invoke: &MockAuthInvoke {
            contract: &contract_id,
            fn_name: "init",
            args: vec![
                &env,
                owner.clone().into_val(&env),
                agent.clone().into_val(&env),
                THRESHOLD_BPS.into_val(&env),
                MAX_UNITS.into_val(&env),
                MAX_PROCEEDS.into_val(&env),
                COOLDOWN_SECS.into_val(&env),
            ],
            sub_invokes: &[],
        },
    }
    .into()]);
    client.init(&owner, &agent, &THRESHOLD_BPS, &MAX_UNITS, &MAX_PROCEEDS, &COOLDOWN_SECS);

    env.set_auths(&[]);
    client.set_caps(&true, &THRESHOLD_BPS, &MAX_UNITS, &MAX_PROCEEDS, &COOLDOWN_SECS);
}
