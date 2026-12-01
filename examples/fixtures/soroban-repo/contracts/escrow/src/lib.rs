#![no_std]
use soroban_sdk::{contract, contractimpl, Address, Env};

#[contract]
pub struct EscrowFixture;

#[contractimpl]
impl EscrowFixture {
    pub fn authorize_release(_env: Env, signer: Address) -> bool {
        signer.require_auth();
        true
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn authorizes_signer() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(EscrowFixture, ());
        let client = EscrowFixtureClient::new(&env, &contract_id);
        let signer = Address::generate(&env);
        assert!(client.authorize_release(&signer));
    }
}
