//! Shared pool for trusted endpoints. Per-request overrides may shorten or
//! extend the timeout, but redirects must never forward credentials.
use std::{
    net::ToSocketAddrs,
    sync::{Arc, OnceLock},
    time::Duration,
};

pub fn agent() -> Result<&'static ureq::Agent, String> {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    if let Some(agent) = AGENT.get() {
        return Ok(agent);
    }
    // A transient TLS setup failure should not poison subsequent requests.
    let connector = native_tls::TlsConnector::new().map_err(|_| "网络初始化失败")?;
    Ok(AGENT.get_or_init(|| {
        ureq::AgentBuilder::new()
            .timeout(Duration::from_secs(6))
            .redirects(0)
            .resolver(|host: &str| {
                let mut addresses: Vec<_> = host.to_socket_addrs()?.collect();
                addresses.sort_by_key(|address| address.is_ipv6());
                Ok(addresses)
            })
            .tls_connector(Arc::new(connector))
            .build()
    }))
}
