#[macro_use]
mod sqlite;
pub mod ledger;
mod db;
mod hbcu_catalog_seed;
mod connect;
mod escrow;
mod events_ticketing;
mod club_activities;
mod studio;
mod secure_dm;
mod blob_store;
mod key_store;
mod relay_manager;
mod portfolio_sync;
mod sendme_share;
mod reticulum_bridge;
mod delivery_tier;
mod rns_t3;
mod rns_routing;
mod rns_courier;
mod instance_profile;
mod tier0_benchmark;

#[cfg(target_os = "macos")]
mod media_capture;

#[cfg(feature = "iroh")]
mod iroh_node;

#[cfg(feature = "bkspc-devnet")]
mod bkspc_program;
#[cfg(feature = "bkspc-devnet")]
mod bkspc_settlement;

#[cfg(feature = "bkspc-devnet")]
use std::str::FromStr;
#[cfg(feature = "bkspc-devnet")]
use solana_sdk::pubkey::Pubkey;

#[cfg(feature = "bkspc-devnet")]
mod nft_mint;

#[cfg(test)]
mod tests;

#[cfg(all(test, feature = "iroh"))]
mod tests_iroh;

#[cfg(test)]
mod tests_nostr_relay;

#[cfg(all(test, feature = "rns-t3-net"))]
mod rns_local_hop;

#[cfg(all(test, feature = "rns-t3-net"))]
mod rns_tcp_pair;

#[cfg(all(test, feature = "rns-t3-net"))]
mod rns_lan;

use blob_store::BlobStore;
use key_store::KeyStore;
use db::{
  AppError, ApproveWallPostResult, BlobRecord, Community, CreatePostResult, CreateReplyResult,
  CrossTownEvent, Database, EarnResult, EarnSummary, HbcuRow, JoinYardResult, KarmaLeaderboardEntry,
  PaginatedPosts,
  CommunityRoleEntry, RepostFeedItem, RepostResult, RsvpYardEventResult, ToggleLikeResult,
  YardEvent,
  NetworkStats,
  Notification, Post, Relay, Reply, UploadBlobResult, User, WalletTx, WallPost, WallPostResult,
  EconomyAppeal, TokenomicsPolicy, WithdrawEligibility, WITHDRAW_SETTLEMENT_FEE_BPS,
  MARKETPLACE_PLATFORM_FEE_BPS,
  calc_platform_fee,
  RelayConnectionRecord, RelayEventRecord,
  validate_handle, validate_display_name, validate_content, validate_post_body, validate_bio, validate_town,
};
use relay_manager::{RelayManager, RelayStatus, NostrEventData};
#[cfg(feature = "iroh")]
use iroh_node::IrohNode;
use secp256k1::{Secp256k1, XOnlyPublicKey, schnorr};
use sha2::{Sha256, Digest};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::{State, Manager};
use std::sync::Mutex;

// ─── Session Management ──────────────────────────────────

struct SessionInfo {
  handle: String,
  pubkey: String,
  created_at: Instant,
}

struct PendingChallenge {
  handle: String,
  challenge: String,
  created_at: Instant,
}

/// The desktop build connects every Nostr relay and starts Iroh off the UI thread.
/// Yard CI uses `--no-default-features`, so it does not get `full-release`.
/// `BLKSPACE_FULL_MESH=0` or `BLKSPACE_YARD_BOOT=1` keeps the one-relay yard path.
fn full_mesh_startup() -> bool {
  match std::env::var("BLKSPACE_FULL_MESH").as_deref() {
    Ok("1") => return true,
    Ok("0") => return false,
    _ => {}
  }
  if std::env::var("BLKSPACE_YARD_BOOT").as_deref() == Ok("1") {
    return false;
  }
  cfg!(feature = "full-release")
}

struct AppState {
  db: Database,
  blob_store: BlobStore,
  #[cfg(feature = "iroh")]
  iroh: Mutex<Option<IrohNode>>,
  #[cfg(not(feature = "iroh"))]
  iroh: Option<()>,
  app_dir: PathBuf,
  key_store: KeyStore,
  sessions: Mutex<HashMap<String, SessionInfo>>,
  challenges: Mutex<HashMap<String, PendingChallenge>>,
  rate_limiter: Mutex<HashMap<String, Vec<i64>>>,
  relay_manager: Mutex<RelayManager>,
  relay_town_subscriptions: Mutex<Vec<String>>,
  portfolio_sync_lock: Mutex<()>,
}

const RATE_LIMIT_WINDOW: i64 = 60;
const RATE_LIMIT_MAX: usize = 30;

fn check_rate_limit(
  rate_limiter: &Mutex<HashMap<String, Vec<i64>>>,
  pubkey: &str,
) -> Result<(), String> {
  let now = chrono::Utc::now().timestamp();
  let mut map = rate_limiter.lock().unwrap();
  let timestamps = map.entry(pubkey.to_string()).or_default();
  timestamps.retain(|&t| now - t < RATE_LIMIT_WINDOW);
  if timestamps.len() >= RATE_LIMIT_MAX {
    let retry_after = RATE_LIMIT_WINDOW - (now - timestamps[0]);
    return Err(format!("Rate limit exceeded — try again in {}s", retry_after));
  }
  timestamps.push(now);
  Ok(())
}

fn generate_token() -> String {
  uuid::Uuid::new_v4().to_string()
}

fn generate_challenge() -> String {
  uuid::Uuid::new_v4().to_string()
}

fn verify_nostr_auth_event(
  event_json: &str,
  challenge: &str,
) -> Result<String, String> {
  let event: serde_json::Value = serde_json::from_str(event_json)
    .map_err(|_| "Invalid event JSON".to_string())?;

  let pubkey_hex = event["pubkey"].as_str()
    .ok_or("Missing pubkey".to_string())?;
  let sig_hex = event["sig"].as_str()
    .ok_or("Missing signature".to_string())?;
  let kind = event["kind"].as_i64()
    .ok_or("Missing kind".to_string())?;
  let created_at = event["created_at"].as_i64()
    .ok_or("Missing created_at".to_string())?;
  let content = event["content"].as_str().unwrap_or("");
  let tags = event["tags"].as_array()
    .ok_or("Missing tags".to_string())?;

  if kind != 22242 {
    return Err("Invalid event kind, expected 22242".to_string());
  }

  let has_challenge = tags.iter().any(|t| {
    t.as_array().map(|a| {
      a.len() >= 2
        && a[0].as_str() == Some("challenge")
        && a[1].as_str() == Some(challenge)
    }).unwrap_or(false)
  });
  if !has_challenge {
    return Err("Challenge mismatch".to_string());
  }

  let now = chrono::Utc::now().timestamp();
  if (now - created_at).abs() > 120 {
    return Err("Auth event expired".to_string());
  }

  // Reconstruct event ID: SHA256([0, pubkey, created_at, kind, tags, content])
  let serialized = serde_json::json!([0, pubkey_hex, created_at, kind, tags, content]);
  let canonical = serde_json::to_string(&serialized)
    .map_err(|_| "Serialization error".to_string())?;
  let event_id = Sha256::digest(canonical.as_bytes());

  // Verify Schnorr signature
  let secp = Secp256k1::new();
  let pubkey = XOnlyPublicKey::from_slice(
    &hex::decode(pubkey_hex).map_err(|_| "Invalid pubkey hex".to_string())?
  ).map_err(|_| "Invalid pubkey".to_string())?;
  let sig = schnorr::Signature::from_slice(
    &hex::decode(sig_hex).map_err(|_| "Invalid sig hex".to_string())?
  ).map_err(|_| "Invalid signature".to_string())?;
  secp.verify_schnorr(&sig, &event_id, &pubkey)
    .map_err(|_| "Signature verification failed".to_string())?;

  Ok(pubkey_hex.to_string())
}

// ─── Auth Commands ───────────────────────────────────────

fn issue_challenge(state: &AppState, handle: &str) -> Result<String, String> {
  validate_handle(handle).map_err(map_err)?;
  let challenge = generate_challenge();
  let mut challenges = state.challenges.lock().unwrap();
  challenges.insert(challenge.clone(), PendingChallenge {
    handle: handle.to_string(),
    challenge: challenge.clone(),
    created_at: Instant::now(),
  });
  // Clean expired challenges
  challenges.retain(|_, c| c.created_at.elapsed() < Duration::from_secs(120));
  Ok(challenge)
}

#[tauri::command]
fn get_challenge(state: State<AppState>, handle: String) -> Result<String, String> {
  issue_challenge(&state, &handle)
}

#[tauri::command]
fn login(
  state: State<AppState>,
  handle: String,
  pubkey: String,
  challenge: String,
  auth_event: String,
) -> Result<String, String> {
  // Validate challenge exists, not expired, and was issued for this handle
  {
    let mut challenges = state.challenges.lock().unwrap();
    let c = challenges.remove(&challenge)
      .ok_or("Challenge not found or expired, request a new one".to_string())?;
    if c.created_at.elapsed() > Duration::from_secs(120) {
      return Err("Challenge expired".to_string());
    }
    if c.handle != handle {
      return Err("Challenge was issued for a different user".to_string());
    }
  }

  // Verify auth event signature
  let verified_pubkey = verify_nostr_auth_event(&auth_event, &challenge)?;

  if verified_pubkey != pubkey {
    return Err("Pubkey mismatch in auth event".to_string());
  }

  // Look up user
  let user = state.db.get_user(&handle)
    .map_err(|_| "Database error".to_string())?;
  let user = user.ok_or("User not found".to_string())?;

  // Require matching pubkey — never auto-link (prevents key-replacement attack)
  if user.pubkey != pubkey {
    if user.pubkey.is_empty() {
      return Err("No Nostr key linked to this account. Use link_pubkey to set one.".to_string());
    }
    return Err("Pubkey does not match existing user".to_string());
  }

  // Create session
  let token = generate_token();
  let mut sessions = state.sessions.lock().unwrap();
  sessions.insert(token.clone(), SessionInfo {
    handle: handle.clone(),
    pubkey,
    created_at: Instant::now(),
  });
  // Clean old sessions
  sessions.retain(|_, s| s.created_at.elapsed() < Duration::from_secs(86400));

  Ok(token)
}

fn sign_stored_login_event(
  keys: &nostr_sdk::prelude::Keys,
  challenge: &str,
) -> Result<String, String> {
  use nostr_sdk::prelude::{EventBuilder, Kind, Tag};

  let tags = vec![
    Tag::parse(vec!["challenge".to_string(), challenge.to_string()])
      .map_err(|e| format!("Could not build login challenge tag: {e}"))?,
    Tag::parse(vec!["relay".to_string(), "blkspace".to_string()])
      .map_err(|e| format!("Could not build login relay tag: {e}"))?,
  ];
  let runtime = tokio::runtime::Builder::new_current_thread()
    .enable_all()
    .build()
    .map_err(|e| format!("Could not create login signing runtime: {e}"))?;
  let event = runtime.block_on(async {
    EventBuilder::new(Kind::Custom(22242), "")
      .tags(tags)
      .sign(keys)
      .await
      .map_err(|e| format!("Could not sign stored-key login: {e}"))
  })?;
  serde_json::to_string(&event).map_err(|e| format!("Could not encode login event: {e}"))
}

/// Re-authenticate on the same device without exposing or re-entering the key.
/// The Rust key store signs the challenge; the WebView receives only a session token.
#[tauri::command]
fn login_with_stored_key(
  state: State<AppState>,
  handle: String,
) -> Result<String, String> {
  validate_handle(&handle).map_err(map_err)?;
  let keys = load_user_nostr_keys(&state, &handle)?;
  let challenge = issue_challenge(&state, &handle)?;
  let auth_event = sign_stored_login_event(&keys, &challenge)?;
  let pubkey = keys.public_key().to_hex();
  login(state, handle, pubkey, challenge, auth_event)
}

#[tauri::command]
fn verify_session(state: State<AppState>, session_token: String) -> Result<String, String> {
  let sessions = state.sessions.lock().unwrap();
  let info = sessions.get(&session_token)
    .ok_or("Invalid or expired session".to_string())?;
  if info.created_at.elapsed() > Duration::from_secs(86400) {
    return Err("Session expired".to_string());
  }
  Ok(info.handle.clone())
}

#[tauri::command]
fn logout(state: State<AppState>, session_token: String) -> Result<(), String> {
  let mut sessions = state.sessions.lock().unwrap();
  sessions.remove(&session_token);
  Ok(())
}

// ─── Key Store (OS keychain + encrypted file fallback) ───

#[tauri::command]
fn store_key(state: State<AppState>, session_token: String, handle: String, key: String) -> Result<(), String> {
  let session_handle = check_session_rate_limit(&state, &session_token)?;
  if session_handle != handle {
    return Err("Cannot store key for a different user".to_string());
  }
  validate_handle(&handle).map_err(map_err)?;
  state.key_store.store(&handle, key.trim())?;
  Ok(())
}

/// Explicit recovery export only. Requires confirm_export == "EXPORT_RECOVERY_KEY".
/// Routine signing must use `load_user_nostr_keys` in Rust — never call this for publish.
#[tauri::command]
fn export_recovery_key(
  state: State<AppState>,
  session_token: String,
  handle: String,
  confirm_export: String,
) -> Result<Option<String>, String> {
  if confirm_export != "EXPORT_RECOVERY_KEY" {
    return Err("Recovery export requires explicit confirmation".to_string());
  }
  let session_handle = check_session_rate_limit(&state, &session_token)?;
  if session_handle != handle {
    return Err("Cannot export key for a different user".to_string());
  }
  validate_handle(&handle).map_err(map_err)?;
  state.key_store.load(&handle)
}

#[tauri::command]
fn has_key(state: State<AppState>, session_token: String, handle: String) -> Result<bool, String> {
  let session_handle = get_handle_from_session(&state, &session_token)?;
  if session_handle != handle {
    return Err("Cannot check key for a different user".to_string());
  }
  validate_handle(&handle).map_err(map_err)?;
  Ok(state.key_store.exists(&handle))
}

/// Load the user's real Nostr signing keys from the secure store (for real signed events / Nostr hygiene).
fn load_user_nostr_keys(state: &AppState, handle: &str) -> Result<nostr_sdk::prelude::Keys, String> {
  if let Some(secret) = state.key_store.load(handle)? {
    let trimmed = secret.trim();
    if let Ok(keys) = nostr_sdk::prelude::Keys::parse(trimmed) {
      return Ok(keys);
    }
  }
  Err("no user nostr key".to_string())
}

/// Never publish social content with the ephemeral relay-manager key.
fn user_nostr_keys_for_publish(
  state: &AppState,
  handle: &str,
  context: &str,
) -> Option<nostr_sdk::prelude::Keys> {
  match load_user_nostr_keys(state, handle) {
    Ok(keys) => Some(keys),
    Err(e) => {
      log::warn!("Skipping Nostr {context} for {handle}: {e}");
      None
    }
  }
}

fn format_hbcu_town_tag(town: &str) -> String {
  let t = town.trim().to_lowercase();
  if t.starts_with("hbcu-town:") {
    t
  } else {
    format!("hbcu-town:{t}")
  }
}

/// Normalize a mesh subscription tag.
/// - Yard ids → `hbcu-town:<id>`
/// - Platform intranet tags stay as-is (`blkspace`, `hbcu-intranet`)
fn normalize_subscription_tag(input: &str) -> String {
  let t = input.trim().to_lowercase();
  if t.is_empty() {
    return "hbcu-intranet".to_string();
  }
  // Platform backbone — shared by every HBCU yard (the intranet wire)
  if t == "blkspace" || t == "hbcu-intranet" || t.starts_with("blkspace:") {
    return t;
  }
  if t.starts_with("hbcu-town:") {
    return t;
  }
  // Alias: "intranet" / "mesh" → backbone
  if t == "intranet" || t == "mesh" || t == "all" {
    return "hbcu-intranet".to_string();
  }
  format_hbcu_town_tag(&t)
}

fn town_id_from_tag(town_tag: &str) -> String {
  town_tag
    .strip_prefix("hbcu-town:")
    .unwrap_or(town_tag)
    .to_string()
}

/// Platform tags every BlkSpace post should carry so all HBCUs share one intranet.
const PLATFORM_INTRANET_TAG: &str = "hbcu-intranet";
const PLATFORM_APP_TAG: &str = "blkspace";

/// Validate signature, town tags, then persist relay event + consensus record.
fn ingest_validated_relay_event(
  state: &AppState,
  event_json: &str,
  relay_url: &str,
  relay_town: Option<&str>,
) -> bool {
  if !validate_incoming_event(event_json).unwrap_or(false) {
    log::warn!("Rejected relay event — signature or id validation failed");
    return false;
  }
  let event: serde_json::Value = match serde_json::from_str(event_json) {
    Ok(v) => v,
    Err(_) => return false,
  };
  let event_id = match event["id"].as_str() {
    Some(v) => v,
    None => return false,
  };
  let kind_i64 = event["kind"].as_i64().unwrap_or(0);
  let pubkey = event["pubkey"].as_str().unwrap_or("");
  let content = event["content"].as_str().unwrap_or("");
  let created_at = event["created_at"].as_i64().unwrap_or(0);
  let tags_json = serde_json::to_string(&event["tags"]).unwrap_or_else(|_| "[]".to_string());

  if !state
    .db
    .validate_relay_event_tags(kind_i64, &tags_json, relay_town)
  {
    log::warn!("Rejected event {event_id} — missing or invalid t:hbcu-town tag");
    return false;
  }

  let _ = state.db.store_nostr_event_json(event_id, event_json);
  let content_hash = format!("{:x}", sha2::Sha256::digest(content.as_bytes()));
  let _ = state.db.insert_relay_event(
    event_id,
    relay_url,
    kind_i64,
    pubkey,
    content,
    &tags_json,
    created_at,
  );
  let _ = state.db.record_relay_consensus(event_id, relay_url, &content_hash);
  // Signature and town tag already passed. Kind 1 is the only feed entity.
  if kind_i64 == 1 {
    let _ = state.db.materialize_kind1_note(
      event_id,
      pubkey,
      content,
      &tags_json,
      relay_url,
      created_at,
    );
  }
  true
}

fn validate_blob_hash(hash: &str) -> Result<(), String> {
  if hash.len() != 64 || !hash.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f')) {
    return Err("Invalid blob hash — expected 64 lowercase hex characters".to_string());
  }
  Ok(())
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NostrEventVerification {
  valid: bool,
  status: String,
  message: Option<String>,
  event_id: Option<String>,
  pubkey: Option<String>,
  kind: Option<i64>,
}

fn verify_nostr_event_detail(event_json: &str) -> NostrEventVerification {
  let fail = |status: &str, message: &str, event: &serde_json::Value| NostrEventVerification {
    valid: false,
    status: status.to_string(),
    message: Some(message.to_string()),
    event_id: event["id"].as_str().map(|s| s.to_string()),
    pubkey: event["pubkey"].as_str().map(|s| s.to_string()),
    kind: event["kind"].as_i64(),
  };

  let event: serde_json::Value = match serde_json::from_str(event_json) {
    Ok(v) => v,
    Err(_) => {
      return NostrEventVerification {
        valid: false,
        status: "error".to_string(),
        message: Some("Invalid event JSON".to_string()),
        event_id: None,
        pubkey: None,
        kind: None,
      };
    }
  };

  let pubkey = match event["pubkey"].as_str() {
    Some(v) => v,
    None => return fail("error", "Missing pubkey", &event),
  };
  let id = match event["id"].as_str() {
    Some(v) => v,
    None => return fail("error", "Missing event id", &event),
  };
  let created_at = match event["created_at"].as_i64() {
    Some(v) => v,
    None => return fail("error", "Missing timestamp", &event),
  };
  let kind = match event["kind"].as_i64() {
    Some(v) => v,
    None => return fail("error", "Missing kind", &event),
  };
  let sig = match event["sig"].as_str() {
    Some(v) => v,
    None => return fail("error", "Missing signature", &event),
  };

  if pubkey.len() != 64 {
    return fail("invalid", "Invalid pubkey format", &event);
  }
  if id.len() != 64 {
    return fail("invalid", "Invalid event id format", &event);
  }

  let now = chrono::Utc::now().timestamp();
  if (now - created_at).abs() > 86400 {
    return fail("expired", "Event timestamp outside 24h verification window", &event);
  }

  let secp = Secp256k1::new();
  let pubkey_obj = match XOnlyPublicKey::from_slice(&hex::decode(pubkey).unwrap_or_default()) {
    Ok(v) => v,
    Err(_) => return fail("invalid", "Invalid pubkey", &event),
  };
  let sig_obj = match schnorr::Signature::from_slice(&hex::decode(sig).unwrap_or_default()) {
    Ok(v) => v,
    Err(_) => return fail("invalid", "Invalid signature encoding", &event),
  };

  let tags = match event["tags"].as_array() {
    Some(v) => v,
    None => return fail("error", "Missing tags", &event),
  };
  let serialized = serde_json::json!([
    0,
    pubkey,
    created_at,
    kind,
    tags,
    event["content"].as_str().unwrap_or("")
  ]);
  let canonical = match serde_json::to_string(&serialized) {
    Ok(v) => v,
    Err(_) => return fail("error", "Serialization error", &event),
  };
  let event_id = Sha256::digest(canonical.as_bytes());
  let computed_id = hex::encode(event_id);
  if computed_id != id {
    return fail("invalid", "Event id does not match canonical hash", &event);
  }

  if secp.verify_schnorr(&sig_obj, &event_id, &pubkey_obj).is_err() {
    return fail("invalid", "Schnorr signature verification failed", &event);
  }

  NostrEventVerification {
    valid: true,
    status: "valid".to_string(),
    message: None,
    event_id: Some(id.to_string()),
    pubkey: Some(pubkey.to_string()),
    kind: Some(kind),
  }
}

pub(crate) fn validate_incoming_event(event_json: &str) -> Result<bool, String> {
  let result = verify_nostr_event_detail(event_json);
  if result.valid {
    Ok(true)
  } else if result.status == "expired" {
    Ok(false)
  } else {
    Err(result.message.unwrap_or_else(|| "Invalid event".to_string()))
  }
}

#[tauri::command]
fn verify_nostr_event(event_json: String) -> Result<NostrEventVerification, String> {
  Ok(verify_nostr_event_detail(&event_json))
}

#[tauri::command]
fn get_nostr_event_json(state: State<AppState>, event_id: String) -> Result<Option<String>, String> {
  state
    .db
    .get_nostr_event_json(&event_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn verify_nostr_event_by_id(
  state: State<AppState>,
  event_id: String,
) -> Result<NostrEventVerification, String> {
  match state.db.get_nostr_event_json(&event_id).map_err(|e| e.to_string())? {
    Some(json) => Ok(verify_nostr_event_detail(&json)),
    None => Ok(NostrEventVerification {
      valid: false,
      status: "unknown".to_string(),
      message: Some("No signed event cached locally — connect to relays and sync".to_string()),
      event_id: Some(event_id),
      pubkey: None,
      kind: None,
    }),
  }
}

#[tauri::command]
fn link_pubkey(
  state: State<AppState>,
  handle: String,
  new_pubkey: String,
  challenge: String,
  auth_event: String,
) -> Result<String, String> {
  validate_handle(&handle).map_err(map_err)?;
  if new_pubkey.len() != 64 || !new_pubkey.chars().all(|c| c.is_ascii_hexdigit()) {
    return Err("Invalid pubkey format".to_string());
  }

  // Single-use challenge issued by get_challenge(handle) — not a deterministic string.
  {
    let mut challenges = state.challenges.lock().unwrap();
    let c = challenges
      .remove(&challenge)
      .ok_or("Challenge not found or expired — call get_challenge first".to_string())?;
    if c.created_at.elapsed() > Duration::from_secs(120) {
      return Err("Challenge expired".to_string());
    }
    if c.handle != handle {
      return Err("Challenge was issued for a different user".to_string());
    }
  }

  let verified_pubkey = verify_nostr_auth_event(&auth_event, &challenge)?;
  if verified_pubkey != new_pubkey {
    return Err("Pubkey mismatch in auth event".to_string());
  }

  // Verify the handle has no pubkey yet
  let user = state.db.get_user(&handle)
    .map_err(|_| "Database error".to_string())?
    .ok_or("User not found".to_string())?;
  if !user.pubkey.is_empty() {
    return Err("User already has a linked Nostr key".to_string());
  }

  state.db.set_user_pubkey(&handle, &new_pubkey)
    .map_err(|_| "Failed to link pubkey".to_string())?;

  // Create session
  let token = generate_token();
  let mut sessions = state.sessions.lock().unwrap();
  sessions.insert(token.clone(), SessionInfo {
    handle: handle.clone(),
    pubkey: new_pubkey,
    created_at: Instant::now(),
  });
  sessions.retain(|_, s| s.created_at.elapsed() < Duration::from_secs(86400));

  Ok(token)
}

fn map_err(e: AppError) -> String {
  e.to_string()
}

fn get_session_info(state: &AppState, session_token: &str) -> Result<(String, String), String> {
  let sessions = state.sessions.lock().unwrap();
  let info = sessions.get(session_token)
    .ok_or("Authentication required — please sign in".to_string())?;
  if info.created_at.elapsed() > Duration::from_secs(86400) {
    return Err("Session expired, please sign in again".to_string());
  }
  Ok((info.handle.clone(), info.pubkey.clone()))
}

fn get_handle_from_session(state: &AppState, session_token: &str) -> Result<String, String> {
  get_session_info(state, session_token).map(|(h, _)| h)
}

fn check_session_rate_limit(state: &AppState, session_token: &str) -> Result<String, String> {
  let (handle, pubkey) = get_session_info(state, session_token)?;
  check_rate_limit(&state.rate_limiter, &pubkey)?;
  Ok(handle)
}

// ─── Role authorization ──────────────────────────────────

const NODE_ROLE_ADMIN: &str = "admin";
const COMMUNITY_OWNER_ROLE: &str = "Admin";
const COMMUNITY_MODERATOR_ROLE: &str = "Yard Mod";
const COMMUNITY_ROLES: &[&str] = &["Student", "Yard Mod", "Alum", "Admin"];

fn is_node_admin(db: &Database, handle: &str) -> Result<bool, String> {
  let role = db.get_node_role(handle).map_err(|e| e.to_string())?;
  Ok(role.eq_ignore_ascii_case(NODE_ROLE_ADMIN))
}

/// Caller may set their own node role; changing another user's role requires platform admin.
fn authorize_set_node_role(
  db: &Database,
  caller: &str,
  target: &str,
  role: &str,
) -> Result<(), String> {
  validate_handle(target).map_err(map_err)?;
  let role = role.trim();
  if caller != target && !is_node_admin(db, caller)? {
    return Err("Only platform admins can change another user's node role".to_string());
  }
  if caller == target && !is_node_admin(db, caller)? && role.eq_ignore_ascii_case(NODE_ROLE_ADMIN) {
    return Err("Cannot self-assign platform admin node role".to_string());
  }
  Ok(())
}

fn community_has_owner(db: &Database, community_id: &str) -> Result<bool, String> {
  let roles = db.list_community_roles(community_id).map_err(|e| e.to_string())?;
  Ok(roles.iter().any(|e| e.role == COMMUNITY_OWNER_ROLE))
}

fn is_community_moderator_or_owner(role: &str) -> bool {
  role == COMMUNITY_OWNER_ROLE || role == COMMUNITY_MODERATOR_ROLE
}

/// Only yard owners (Admin) and moderators (Yard Mod) may assign community roles.
fn authorize_set_community_role(
  db: &Database,
  caller: &str,
  community_id: &str,
  target: &str,
  new_role: &str,
) -> Result<(), String> {
  let community_id = community_id.trim();
  if community_id.is_empty() {
    return Err("Community ID required".to_string());
  }
  validate_handle(target).map_err(map_err)?;
  if !COMMUNITY_ROLES.contains(&new_role) {
    return Err("Invalid community role".to_string());
  }
  if !db.is_yard_member(caller, community_id).map_err(|e| e.to_string())? {
    return Err("Join the yard before assigning roles".to_string());
  }

  // Bootstrap: first owner claims Admin for themselves when the yard has none yet.
  if !community_has_owner(db, community_id)?
    && caller == target
    && new_role == COMMUNITY_OWNER_ROLE
  {
    return Ok(());
  }

  let caller_role = db
    .get_community_role(community_id, caller)
    .map_err(|e| e.to_string())?;
  if !is_community_moderator_or_owner(&caller_role) {
    return Err("Only yard owners and moderators can assign community roles".to_string());
  }

  if caller_role == COMMUNITY_MODERATOR_ROLE {
    if new_role == COMMUNITY_OWNER_ROLE {
      return Err("Only yard owners can assign the Admin role".to_string());
    }
    let target_role = db
      .get_community_role(community_id, target)
      .map_err(|e| e.to_string())?;
    if target_role == COMMUNITY_OWNER_ROLE {
      return Err("Moderators cannot change an owner's role".to_string());
    }
  }

  Ok(())
}

/// Only yard owners and moderators may publish yard events.
pub(crate) fn authorize_create_yard_event(
  db: &Database,
  caller: &str,
  community_id: &str,
) -> Result<(), String> {
  let community_id = community_id.trim();
  if community_id.is_empty() {
    return Err("Community ID required".to_string());
  }
  // Faculty / org leads may host events on the yard their lab targets
  // even before full yard membership (they still join if possible).
  if db
    .connect_is_org_lead_on_yard(caller, community_id)
    .unwrap_or(false)
  {
    let _ = db.join_yard(caller, community_id);
    return Ok(());
  }
  if !db
    .is_yard_member(caller, community_id)
    .map_err(|e| e.to_string())?
  {
    return Err("Join the yard before creating events".to_string());
  }
  let role = db
    .get_community_role(community_id, caller)
    .map_err(|e| e.to_string())?;
  if is_community_moderator_or_owner(&role) {
    return Ok(());
  }
  // Self-attested faculty who joined the yard may host educational events
  // (office hours, info sessions) — not silent drive-by spam: still need membership.
  Err("Only yard owners, moderators, or org leads on this yard can create events".to_string())
}

// ─── User Commands ───────────────────────────────────────

#[tauri::command]
fn get_user(state: State<AppState>, handle: String) -> Result<Option<User>, String> {
  validate_handle(&handle).map_err(map_err)?;
  state.db.get_user(&handle).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_users(state: State<AppState>) -> Result<Vec<User>, String> {
  state.db.list_users().map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn search_users(state: State<AppState>, query: String, limit: Option<i64>) -> Result<Vec<User>, String> {
  let q = query.trim();
  if q.is_empty() {
    return Ok(vec![]);
  }
  let lim = limit.unwrap_or(50).clamp(1, 100);
  state
    .db
    .search_users(q, lim)
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn search_posts(
  state: State<AppState>,
  query: String,
  limit: Option<i64>,
  current_user: Option<String>,
) -> Result<Vec<Post>, String> {
  let q = query.trim();
  if q.is_empty() {
    return Ok(vec![]);
  }
  let lim = limit.unwrap_or(50).clamp(1, 100);
  state
    .db
    .search_posts(q, lim, current_user.as_deref())
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn search_communities(state: State<AppState>, query: String) -> Result<Vec<Community>, String> {
  Ok(state.db.search_communities(query.trim()))
}

#[tauri::command]
fn create_user(state: State<AppState>, handle: String, display_name: String, pubkey: String) -> Result<User, String> {
  validate_handle(&handle).map_err(map_err)?;
  validate_display_name(&display_name).map_err(map_err)?;
  if pubkey.len() != 64 && !pubkey.is_empty() {
    return Err("Invalid pubkey format".to_string());
  }
  state.db.create_user(&handle, &display_name, &pubkey).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn update_user(
  state: State<AppState>,
  session_token: String,
  display_name: String,
  bio: String,
  town: String,
) -> Result<(), String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  validate_display_name(&display_name).map_err(map_err)?;
  validate_bio(&bio).map_err(map_err)?;
  validate_town(&town).map_err(map_err)?;
  state.db.update_user(&handle, &display_name, &bio, &town).map_err(|e| AppError::from(e).to_string())
}

fn theme_name_to_id(theme: &str) -> i64 {
  match theme {
    "pro" => 1,
    "vibrant" => 2,
    "myspace" | "myyard" => 3,
    _ => 0,
  }
}

fn theme_id_to_name(theme_id: i64) -> &'static str {
  match theme_id {
    1 => "pro",
    2 => "vibrant",
    3 => "myyard",
    _ => "classic",
  }
}

fn publish_profile_if_purchase_applied(state: &AppState, buyer: &str, result: &serde_json::Value) {
  let applied = result.get("applied").and_then(|v| v.as_object());
  if applied.map(|o| !o.is_empty()).unwrap_or(false) {
    publish_profile_to_nostr(state, buyer);
  }
}

fn publish_profile_to_nostr(state: &AppState, handle: &str) {
  let user = match state.db.get_user(handle) {
    Ok(Some(u)) => u,
    _ => return,
  };
  let has_relays = state.relay_manager.lock().unwrap().relay_count() > 0;
  if !has_relays {
    return;
  }
  let user_keys = match user_nostr_keys_for_publish(state, handle, "profile publish") {
    Some(k) => k,
    None => return,
  };
  let nostr_client = state.relay_manager.lock().unwrap().client().clone();
  let theme_name = theme_id_to_name(user.theme_id);
  let profile_content = serde_json::json!({
    "name": user.display_name,
    "about": user.bio,
    "picture": user.avatar_url,
    "blkspace": {
      "theme": theme_name,
      "music_hash": user.music_hash,
      "town": user.town,
    }
  });
  let content_str = profile_content.to_string();

  if let Ok(rt) = tokio::runtime::Runtime::new() {
    let _ = rt.block_on(async {
      use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
      let mut tag_vecs: Vec<Vec<String>> = vec![
        vec!["t".to_string(), format!("hbcu-town:{}", user.town)],
        vec!["t".to_string(), PLATFORM_APP_TAG.to_string()],
        vec!["t".to_string(), PLATFORM_INTRANET_TAG.to_string()],
        vec!["theme".to_string(), theme_name.to_string()],
      ];
      if !user.music_hash.is_empty() {
        tag_vecs.push(vec!["music".to_string(), user.music_hash.clone()]);
        if let Ok(Some(rec)) = state.db.get_blob_record(&user.music_hash) {
          if let Some(cid) = rec.cid.as_ref() {
            tag_vecs.push(vec!["cid".to_string(), cid.clone()]);
          }
        }
      }
      let nostr_tags: Vec<Tag> = tag_vecs
        .iter()
        .filter_map(|t| Tag::parse(t.clone()).ok())
        .collect();
      let event = EventBuilder::new(Kind::Metadata, &content_str)
        .tags(nostr_tags)
        .sign(&user_keys)
        .await
        .map_err(|e| format!("Profile sign failed: {}", e))?;
      let event_id_hex = event.id.to_hex();
      if let Ok(json) = serde_json::to_string(&event) {
        let _ = state.db.store_nostr_event_json(&event_id_hex, &json);
      }
      nostr_client
        .send_event(event)
        .await
        .map_err(|e| format!("Profile publish failed: {}", e))?;
      Ok::<_, String>(())
    });
  }
}

#[tauri::command]
fn update_profile_customization(
  state: State<AppState>,
  session_token: String,
  theme: String,
  music_hash: Option<String>,
) -> Result<User, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  let theme_id = theme_name_to_id(&theme);
  let music = music_hash.unwrap_or_default();
  if music.len() == 64 {
    validate_blob_hash(&music).map_err(|e| e.to_string())?;
  }
  let user = state
    .db
    .update_profile_customization(&handle, theme_id, &music)
    .map_err(|e| AppError::from(e).to_string())?;
  publish_profile_to_nostr(&state, &handle);
  Ok(user)
}

#[tauri::command]
fn set_node_role(state: State<AppState>, session_token: String, handle: String, role: String) -> Result<(), String> {
  let caller = check_session_rate_limit(&state, &session_token)?;
  authorize_set_node_role(&state.db, &caller, &handle, &role)?;
  state.db.set_node_role(&handle, role.trim()).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_community_role(state: State<AppState>, session_token: String, community_id: String, handle: String, role: String) -> Result<(), String> {
  let caller = check_session_rate_limit(&state, &session_token)?;
  authorize_set_community_role(&state.db, &caller, &community_id, &handle, &role)?;
  state.db.set_community_role(&community_id, &handle, &role).map_err(|e| e.to_string())
}

fn publish_kind3_contact_list(state: &AppState, follower: &str) -> Result<(), String> {
  let has_relays = state.relay_manager.lock().unwrap().relay_count() > 0;
  if !has_relays {
    return Ok(());
  }
  let following = state.db.get_following_for(follower).map_err(|e| e.to_string())?;
  let keys = match user_nostr_keys_for_publish(state, follower, "contact list publish") {
    Some(k) => k,
    None => return Ok(()),
  };
  let client = state.relay_manager.lock().unwrap().client().clone();
  let rt = tokio::runtime::Runtime::new().map_err(|e| e.to_string())?;
  rt.block_on(async {
    use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
    let mut ntags: Vec<Tag> = Vec::new();
    for handle in following {
      if let Ok(Some(user)) = state.db.get_user(&handle) {
        if user.pubkey.len() == 64 {
          if let Ok(tag) = Tag::parse(vec!["p".to_string(), user.pubkey]) {
            ntags.push(tag);
          }
        }
      }
    }
    let event = EventBuilder::new(Kind::ContactList, "")
      .tags(ntags)
      .sign(&keys)
      .await
      .map_err(|e| format!("Kind 3 sign: {}", e))?;
    let _ = client.send_event(event).await;
    Ok::<_, String>(())
  })
}

#[tauri::command]
fn toggle_follow(state: State<AppState>, session_token: String, followed_handle: String) -> Result<bool, String> {
  let follower = get_handle_from_session(&state, &session_token)?;
  let is_following = state.db.toggle_follow(&follower, &followed_handle).map_err(|e| e.to_string())?;
  let _ = publish_kind3_contact_list(&state, &follower);
  Ok(is_following)
}

#[tauri::command]
fn queue_social_action(
  state: State<AppState>,
  session_token: String,
  action_type: String,
  post_id: Option<i64>,
  target_handle: Option<String>,
  desired_state: Option<bool>,
  content: Option<String>,
) -> Result<serde_json::Value, String> {
  let (handle, actor_pubkey) = get_session_info(&state, &session_token)?;
  let action_uid = uuid::Uuid::new_v4().to_string();
  let action = action_type.trim().to_ascii_lowercase();
  let reply_content = content.unwrap_or_default().trim().to_string();

  match action.as_str() {
    "like" | "repost" => {
      let post_id = post_id.ok_or("A post is required for this action.")?;
      let post_uid = state
        .db
        .post_uid_for_display_id(post_id)
        .map_err(|e| format!("Could not resolve post identity: {e}"))?;
      let desired = desired_state.unwrap_or_else(|| {
        if post_id >= 0 {
          if action == "like" {
            !state.db.is_liked(post_id, &handle).unwrap_or(false)
          } else {
            !state.db.is_reposted(post_id, &handle).unwrap_or(false)
          }
        } else {
          state
            .db
            .social_state(&post_uid, &actor_pubkey)
            .ok()
            .flatten()
            .map(|state| {
              if action == "like" { !state.liked } else { !state.reposted }
            })
            .unwrap_or(true)
        }
      });
      if post_id >= 0 {
        if action == "like" {
          state
            .db
            .set_like_state(post_id, &handle, desired)
            .map_err(|e| e.to_string())?;
        } else {
          state
            .db
            .set_repost_state(post_id, &handle, desired)
            .map_err(|e| e.to_string())?;
        }
      } else {
        let mut social = state
          .db
          .social_state(&post_uid, &actor_pubkey)
          .map_err(|e| e.to_string())?
          .unwrap_or(db::HostedSocialState {
            post_uid: post_uid.clone(),
            liked: false,
            reposted: false,
            likes_count: 0,
            replies_count: 0,
            reposts_count: 0,
            revision: 0,
          });
        if action == "like" && social.liked != desired {
          social.likes_count = (social.likes_count + if desired { 1 } else { -1 }).max(0);
          social.liked = desired;
        }
        if action == "repost" && social.reposted != desired {
          social.reposts_count = (social.reposts_count + if desired { 1 } else { -1 }).max(0);
          social.reposted = desired;
        }
        state
          .db
          .upsert_social_state(&social, &actor_pubkey)
          .map_err(|e| e.to_string())?;
      }
      state
        .db
        .enqueue_social_action(
          &action_uid,
          &actor_pubkey,
          &action,
          Some(&post_uid),
          None,
          None,
          Some(desired),
          None,
          None,
          0,
        )
        .map_err(|e| e.to_string())?;
      Ok(serde_json::json!({
        "ok": true,
        "pending": true,
        "actionUid": action_uid,
        "postUid": post_uid,
        "desiredState": desired,
      }))
    }
    "follow" => {
      let followed = target_handle.ok_or("A target handle is required.")?;
      validate_handle(&followed).map_err(map_err)?;
      let desired = desired_state.unwrap_or_else(|| {
        !state
          .db
          .is_following(&handle, &followed)
          .unwrap_or(false)
      });
      let target_exists = state
        .db
        .get_user(&followed)
        .map_err(|e| e.to_string())?
        .is_some();
      if target_exists {
        state
          .db
          .set_follow_state(&handle, &followed, desired)
          .map_err(|e| e.to_string())?;
      }
      let target_pubkey = state
        .db
        .pubkey_for_handle(&followed)
        .map_err(|e| e.to_string())?;
      state
        .db
        .enqueue_social_action(
          &action_uid,
          &actor_pubkey,
          "follow",
          None,
          Some(&followed),
          target_pubkey.as_deref(),
          Some(desired),
          None,
          None,
          0,
        )
        .map_err(|e| e.to_string())?;
      Ok(serde_json::json!({
        "ok": true,
        "pending": true,
        "actionUid": action_uid,
        "targetHandle": followed,
        "desiredState": desired,
      }))
    }
    "reply" => {
      let post_id = post_id.ok_or("A post is required for a reply.")?;
      if reply_content.is_empty() || reply_content.len() > 2_000 {
        return Err("Reply must be between 1 and 2000 characters.".into());
      }
      let post_uid = state
        .db
        .post_uid_for_display_id(post_id)
        .map_err(|e| format!("Could not resolve post identity: {e}"))?;
      let reply_uid = uuid::Uuid::new_v4().to_string();
      let reply = if post_id >= 0 {
        let result = state
          .db
          .create_reply(post_id, &handle, &reply_content)
          .map_err(|e| e.to_string())?;
        let reply_uid = state
          .db
          .reply_uid_for_local_reply(result.reply.id)
          .map_err(|e| e.to_string())?;
        state
          .db
          .enqueue_social_action(
            &action_uid,
            &actor_pubkey,
            "reply",
            Some(&post_uid),
            None,
            None,
            None,
            Some(&reply_uid),
            Some(&reply_content),
            0,
          )
          .map_err(|e| e.to_string())?;
        result.reply
      } else {
        let display = state
          .db
          .get_user(&handle)
          .map_err(|e| e.to_string())?
          .map(|user| user.display_name)
          .unwrap_or_else(|| handle.clone());
        let reply = Reply {
          id: state.db.hosted_reply_local_id(&reply_uid),
          post_id,
          author_handle: handle.clone(),
          author_display_name: display,
          author_avatar_url: String::new(),
          content: reply_content.clone(),
          created_at: chrono::Utc::now().to_rfc3339(),
        };
        state
          .db
          .upsert_hosted_reply(&db::HostedReply {
            reply_uid: reply_uid.clone(),
            post_uid: post_uid.clone(),
            author_handle: handle.clone(),
            author_pubkey: actor_pubkey.clone(),
            content: reply_content.clone(),
            created_at: reply.created_at.clone(),
            pending: true,
          })
          .map_err(|e| e.to_string())?;
        state
          .db
          .enqueue_social_action(
            &action_uid,
            &actor_pubkey,
            "reply",
            Some(&post_uid),
            None,
            None,
            None,
            Some(&reply_uid),
            Some(&reply_content),
            0,
          )
          .map_err(|e| e.to_string())?;
        reply
      };
      Ok(serde_json::json!({
        "ok": true,
        "pending": true,
        "actionUid": action_uid,
        "reply": reply,
      }))
    }
    _ => Err("Unsupported social action.".into()),
  }
}

#[tauri::command]
fn get_following(state: State<AppState>, session_token: String) -> Result<Vec<String>, String> {
  let follower = get_handle_from_session(&state, &session_token)?;
  // Real kind 3 for feeds: toggle_follow publishes signed Kind::Custom(3) p: tags + now persists to follows table.
  // This returns the real list (from DB populated by toggle) so feed Following tab + FYP can use real follows
  // (merged in UI with any localStorage for web/demo). Full future: also fetch latest kind 3 from relays.
  state.db.get_following_for(&follower).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_community_role(state: State<AppState>, session_token: String, community_id: String, handle: String) -> Result<String, String> {
  let _caller = get_handle_from_session(&state, &session_token)?;
  state.db.get_community_role(&community_id, &handle).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_marketplace(state: State<AppState>, session_token: String) -> Result<Vec<serde_json::Value>, String> {
  let _caller = get_handle_from_session(&state, &session_token)?;
  state.db.list_marketplace().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_marketplace_listing(
  state: State<AppState>,
  session_token: String,
  item_type: String,
  item_ref: Option<String>,
  price: i64,
  title: String,
  description: Option<String>,
  is_nft: bool,
  town_tag: Option<String>,
  fulfillment_mode: Option<String>,
  org_id: Option<String>,
  org_split_bps: Option<i64>,
  delivery_hint: Option<String>,
) -> Result<i64, String> {
  let seller = get_handle_from_session(&state, &session_token)?;
  if price <= 0 { return Err("Price must be positive".to_string()); }
  let listing_id = state.db.create_marketplace_listing(
    &seller,
    &item_type,
    item_ref.as_deref(),
    price,
    &title,
    description.as_deref(),
    is_nft,
    town_tag.as_deref(),
    fulfillment_mode.as_deref(),
    org_id.as_deref(),
    org_split_bps,
    delivery_hint.as_deref(),
  )
    .map_err(|e| e.to_string())?;

  // Nostr 30081 NFT listing on create (if NFT or media)
  if (is_nft || item_type == "media" || escrow::ESCROW_DEFAULT_TYPES.contains(&item_type.as_str()))
    && state.relay_manager.lock().unwrap().relay_count() > 0
  {
    if let Some(keys) = user_nostr_keys_for_publish(&state, &seller, "marketplace listing publish") {
    let content = format!("Listed: {}", title);
    let tags: Vec<Vec<String>> = vec![
      vec!["t".to_string(), "blkspace".to_string()],
      vec!["id".to_string(), listing_id.to_string()],
      vec!["price".to_string(), price.to_string()],
    ];
    let client = state.relay_manager.lock().unwrap().client().clone();
    if let Ok(rt) = tokio::runtime::Runtime::new() {
      let _ = rt.block_on(async {
        use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
        let ntags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
        let event = EventBuilder::new(Kind::Custom(30081), &content).tags(ntags).sign(&keys).await.map_err(|e| format!("Nostr sign: {}", e))?;
        let _ = client.send_event(event).await;
        Ok::<_, String>(())
      });
    }
    }
  }
  Ok(listing_id)
}

#[tauri::command]
fn publish_mix(
  state: State<AppState>,
  session_token: String,
  cid: String,
  title: String,
  bpm: Option<i32>,
  key: Option<String>,
  tracklist: Option<String>,
) -> Result<String, String> {
  let author = get_handle_from_session(&state, &session_token)?;
  if state.relay_manager.lock().unwrap().relay_count() == 0 {
    return Err("No relays connected".to_string());
  }
  let keys = match user_nostr_keys_for_publish(&state, &author, "mix publish") {
    Some(k) => k,
    None => return Err("No Nostr signing key for user".to_string()),
  };

  let content = format!("DJ Mix: {}", title);
  let mut tags: Vec<Vec<String>> = vec![
    vec!["t".to_string(), "blkspace".to_string()],
    vec!["cid".to_string(), cid.clone()],
    vec!["title".to_string(), title.clone()],
  ];
  if let Some(b) = bpm {
    tags.push(vec!["bpm".to_string(), b.to_string()]);
  }
  if let Some(k) = key {
    tags.push(vec!["key".to_string(), k]);
  }
  if let Some(tl) = tracklist {
    tags.push(vec!["tracklist".to_string(), tl]);
  }

  let client = state.relay_manager.lock().unwrap().client().clone();
  if let Ok(rt) = tokio::runtime::Runtime::new() {
    let _ = rt.block_on(async {
      use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
      let ntags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
      let event = EventBuilder::new(Kind::Custom(30078), &content)
        .tags(ntags)
        .sign(&keys)
        .await
        .map_err(|e| format!("Nostr sign: {}", e))?;
      let _ = client.send_event(event).await;
      Ok::<_, String>(())
    });
  }

  // Require a local blob record for the CID before treating as a real mix publish.
  // No automatic WB grant on self-attested mix publish (economy abuse surface).
  let blob_ok = state
    .db
    .get_blob_record(&cid)
    .map(|m| m.is_some())
    .unwrap_or(false);
  if !blob_ok {
    return Err("Mix CID not found in local media store — upload the mix first".to_string());
  }

  Ok(cid)
}

#[tauri::command]
fn buy_marketplace_listing(state: State<AppState>, session_token: String, listing_id: i64) -> Result<serde_json::Value, String> {
  let buyer = get_handle_from_session(&state, &session_token)?;
  let row = state
    .db
    .get_marketplace_listing_price(listing_id)
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "Listing not found".to_string())?;
  let (_price, seller, sold) = row;
  if sold {
    return Err("Listing already sold".to_string());
  }
  if seller == buyer {
    return Err("Cannot buy your own listing".to_string());
  }
  let result = state
    .db
    .buy_marketplace_listing(listing_id, &buyer)
    .map_err(|e| e.to_string())?;
  {
    let listing = &result;
    // Publish Nostr receipt for NFT purchase or escrow fund
    let is_escrow = listing["fulfillmentMode"].as_str() == Some("escrow")
      || listing.get("escrowId").is_some();
    if listing["isNft"].as_bool().unwrap_or(false) || is_escrow {
      let has_relays = state.relay_manager.lock().unwrap().relay_count() > 0;
      if has_relays {
        if let Some(keys) = user_nostr_keys_for_publish(&state, &buyer, "marketplace purchase publish") {
        let content = if is_escrow {
          format!(
            "Escrow funded: {} (#{})",
            listing["title"].as_str().unwrap_or("listing"),
            listing_id
          )
        } else {
          format!("Purchased NFT: {}", listing["itemType"])
        };
        let kind = if is_escrow { 30082 } else { 30081 };
        let tags: Vec<Vec<String>> = vec![
          vec!["t".to_string(), "blkspace".to_string()],
          vec!["id".to_string(), listing_id.to_string()],
          vec!["seller".to_string(), listing["seller"].as_str().unwrap_or("").to_string()],
        ];
        let client = state.relay_manager.lock().unwrap().client().clone();
        if let Ok(rt) = tokio::runtime::Runtime::new() {
          let _ = rt.block_on(async {
            use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
            let ntags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
            let event = EventBuilder::new(Kind::Custom(kind), &content).tags(ntags).sign(&keys).await.map_err(|e| format!("Nostr sign: {}", e))?;
            let _ = client.send_event(event).await;
            Ok::<_, String>(())
          });
        }
        }
      }
    }
    // Delivery: if has itemRef (CID/hash), buyer can fetch via existing get_blob / Iroh
    publish_profile_if_purchase_applied(&state, &buyer, &result);
  }
  Ok(result)
}

#[tauri::command]
fn list_my_escrows(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<escrow::EscrowTrade>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.escrow_list_mine(&handle).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_escrow(
  state: State<AppState>,
  session_token: String,
  escrow_id: i64,
) -> Result<Option<escrow::EscrowTrade>, String> {
  let _ = get_handle_from_session(&state, &session_token)?;
  state.db.escrow_get(escrow_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn escrow_mark_delivered(
  state: State<AppState>,
  session_token: String,
  escrow_id: i64,
  delivery_ref: String,
  delivery_note: Option<String>,
) -> Result<serde_json::Value, String> {
  let seller = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .escrow_mark_delivered(
      escrow_id,
      &seller,
      &delivery_ref,
      delivery_note.as_deref(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn escrow_confirm_release(
  state: State<AppState>,
  session_token: String,
  escrow_id: i64,
) -> Result<serde_json::Value, String> {
  let buyer = get_handle_from_session(&state, &session_token)?;
  let result = state
    .db
    .escrow_confirm_release(escrow_id, &buyer)
    .map_err(|e| e.to_string())?;

  // Signed sale receipt on Nostr when relays available
  if state.relay_manager.lock().unwrap().relay_count() > 0 {
    if let Some(keys) = user_nostr_keys_for_publish(&state, &buyer, "escrow receipt publish") {
      let content = result
        .get("receipt")
        .map(|r| r.to_string())
        .unwrap_or_else(|| format!("Escrow released #{escrow_id}"));
      let tags: Vec<Vec<String>> = vec![
        vec!["t".into(), "blkspace".into()],
        vec!["escrow".into(), escrow_id.to_string()],
        vec!["type".into(), "sale_receipt".into()],
      ];
      let client = state.relay_manager.lock().unwrap().client().clone();
      if let Ok(rt) = tokio::runtime::Runtime::new() {
        let _ = rt.block_on(async {
          use nostr_sdk::prelude::{EventBuilder, Kind, Tag};
          let ntags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
          let event = EventBuilder::new(Kind::Custom(30082), &content)
            .tags(ntags)
            .sign(&keys)
            .await
            .map_err(|e| format!("Nostr sign: {e}"))?;
          let _ = client.send_event(event).await;
          Ok::<_, String>(())
        });
      }
    }
  }
  publish_profile_if_purchase_applied(&state, &buyer, &result);
  Ok(result)
}

#[tauri::command]
fn escrow_open_dispute(
  state: State<AppState>,
  session_token: String,
  escrow_id: i64,
  reason: Option<String>,
) -> Result<serde_json::Value, String> {
  let actor = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .escrow_open_dispute(escrow_id, &actor, reason.as_deref())
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn escrow_refund(
  state: State<AppState>,
  session_token: String,
  escrow_id: i64,
) -> Result<serde_json::Value, String> {
  let actor = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .escrow_refund(escrow_id, &actor)
    .map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NftMintResponse {
  mint_address: String,
  metadata_address: String,
  tx_signature: String,
  metadata_uri: String,
  recipient: String,
  simulated: bool,
}

#[tauri::command]
fn mint_mix_nft(
  state: State<AppState>,
  session_token: String,
  recipient_solana_address: String,
  cid: String,
  title: String,
  item_type: String,
  listing_id: Option<i64>,
) -> Result<NftMintResponse, String> {
  let seller = get_handle_from_session(&state, &session_token)?;
  if recipient_solana_address.len() < 32 || recipient_solana_address.len() > 44 {
    return Err("Invalid Solana recipient address".to_string());
  }
  if cid.is_empty() || title.is_empty() {
    return Err("CID and title required".to_string());
  }

  #[cfg(feature = "bkspc-devnet")]
  let result = {
    let minted = nft_mint::mint_media_nft(
      &recipient_solana_address,
      &title,
      &item_type,
      &cid,
      &seller,
    )?;
    state
      .db
      .record_nft_mint(
        &seller,
        &minted.mint_address,
        Some(&minted.metadata_address),
        &item_type,
        Some(&cid),
        &title,
        &minted.tx_signature,
        Some(&minted.metadata_uri),
      )
      .map_err(|e| e.to_string())?;
    if let Some(lid) = listing_id {
      let _ = state
        .db
        .set_listing_nft_mint(lid, &minted.mint_address)
        .map_err(|e| e.to_string())?;
    }
    NftMintResponse {
      mint_address: minted.mint_address,
      metadata_address: minted.metadata_address,
      tx_signature: minted.tx_signature,
      metadata_uri: minted.metadata_uri,
      recipient: minted.recipient,
      simulated: false,
    }
  };

  // Refuse rather than fabricate. This build cannot mint an SPL NFT, and the previous
  // behaviour invented an 88-character base58 signature, wrote it to `nft_mints`, pointed
  // the listing at a `SimNFT…` address, and published a Nostr kind 30080 "Minted NFT"
  // event. Every one of those reads downstream as proof a transfer happened. An NFT
  // receipt that is not a transaction is a false receipt.
  #[cfg(not(feature = "bkspc-devnet"))]
  {
    let _ = (&seller, &recipient_solana_address, &cid, &title, &item_type, &listing_id);
    return Err(
      "On-chain NFT minting is not available in this build. Nothing was minted and no \
       listing was changed."
        .into(),
    );
  }

  // Nostr 30080 NFT mint event. Gated with the rest of the mint body because `result`
  // only exists on the `bkspc-devnet` path; a `return` above would still leave the
  // reference to typecheck when the feature is off.
  #[cfg(feature = "bkspc-devnet")]
  {
    if state.relay_manager.lock().unwrap().relay_count() > 0 {
      if let Some(keys) = user_nostr_keys_for_publish(&state, &seller, "NFT mint publish") {
        let content = format!("Minted NFT: {}", title);
        let tags: Vec<Vec<String>> = vec![
          vec!["t".to_string(), "blkspace".to_string()],
          vec!["mint".to_string(), result.mint_address.clone()],
          vec!["cid".to_string(), cid.clone()],
          vec!["item_type".to_string(), item_type.clone()],
        ];
        let client = state.relay_manager.lock().unwrap().client().clone();
        if let Ok(rt) = tokio::runtime::Runtime::new() {
          let _ = rt.block_on(async {
            use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
            let ntags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
            let event = EventBuilder::new(Kind::Custom(30080), &content)
              .tags(ntags)
              .sign(&keys)
              .await
              .map_err(|e| format!("Nostr sign: {}", e))?;
            let _ = client.send_event(event).await;
            Ok::<_, String>(())
          });
        }
      }
    }

    Ok(result)
  }
}

#[tauri::command]
fn list_owned_nfts(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<serde_json::Value>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .list_nft_mints_for_owner(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_bkspc_purchase_quote(
  state: State<AppState>,
  session_token: String,
  listing_id: i64,
) -> Result<serde_json::Value, String> {
  let _caller = get_handle_from_session(&state, &session_token)?;
  let row = state
    .db
    .get_marketplace_listing_price(listing_id)
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "Listing not found".to_string())?;
  let (price, _seller, sold) = row;
  if sold {
    return Err("Listing already sold".to_string());
  }

  #[cfg(feature = "bkspc-devnet")]
  {
    let quote = bkspc_settlement::marketplace_purchase_quote(price, MARKETPLACE_PLATFORM_FEE_BPS)?;
    return serde_json::to_value(quote).map_err(|e| e.to_string());
  }

  #[cfg(not(feature = "bkspc-devnet"))]
  {
    let fee = calc_platform_fee(price, MARKETPLACE_PLATFORM_FEE_BPS);
    Ok(serde_json::json!({
      "listingPriceWb": price,
      "platformFeeWb": fee,
      "totalWb": price,
      "wired": false,
      "reason": "Build with bkspc-devnet feature for on-chain BKSPC purchases",
    }))
  }
}

#[tauri::command]
fn prepare_bkspc_burn_transaction(
  buyer_solana_address: String,
  burn_raw_amount: u64,
) -> Result<serde_json::Value, String> {
  #[cfg(feature = "bkspc-devnet")]
  {
    let prep = bkspc_settlement::prepare_bkspc_burn_transaction(
      &buyer_solana_address,
      burn_raw_amount,
    )?;
    return serde_json::to_value(prep).map_err(|e| e.to_string());
  }
  #[cfg(not(feature = "bkspc-devnet"))]
  {
    let _ = (buyer_solana_address, burn_raw_amount);
    Err("Build with bkspc-devnet feature for on-chain BKSPC burns".into())
  }
}

#[tauri::command]
fn submit_bkspc_burn_transaction(signed_tx_base64: String) -> Result<String, String> {
  #[cfg(feature = "bkspc-devnet")]
  {
    return bkspc_settlement::submit_bkspc_burn_transaction(&signed_tx_base64);
  }
  #[cfg(not(feature = "bkspc-devnet"))]
  {
    let _ = signed_tx_base64;
    Err("Build with bkspc-devnet feature for on-chain BKSPC burns".into())
  }
}

#[tauri::command]
fn buy_marketplace_listing_bkspc(
  state: State<AppState>,
  session_token: String,
  listing_id: i64,
  buyer_solana_address: String,
  burn_tx_signature: String,
) -> Result<serde_json::Value, String> {
  #[cfg(not(feature = "bkspc-devnet"))]
  {
    let _ = (
      state,
      session_token,
      listing_id,
      buyer_solana_address,
      burn_tx_signature,
    );
    return Err("Build with bkspc-devnet feature for on-chain BKSPC purchases".into());
  }

  #[cfg(feature = "bkspc-devnet")]
  {
  let buyer = get_handle_from_session(&state, &session_token)?;
  if Pubkey::from_str(&buyer_solana_address).is_err() {
    return Err("Invalid buyer Solana address".to_string());
  }
  if burn_tx_signature.is_empty() {
    return Err("Burn transaction signature required".to_string());
  }

  let row = state
    .db
    .get_marketplace_listing_price(listing_id)
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "Listing not found".to_string())?;
  let (price, seller, sold) = row;
  if sold {
    return Err("Listing already sold".to_string());
  }
  if seller == buyer {
    return Err("Cannot buy your own listing".to_string());
  }

  state
    .db
    .ensure_burn_tx_unused(&burn_tx_signature)
    .map_err(|e| e.to_string())?;

  let quote = bkspc_settlement::marketplace_purchase_quote(price, MARKETPLACE_PLATFORM_FEE_BPS)?;
  bkspc_settlement::verify_bkspc_burn_transaction(
    &burn_tx_signature,
    &buyer_solana_address,
    quote.burn_raw_amount,
  )?;

  let mut result = state
    .db
    .buy_marketplace_listing_bkspc(listing_id, &buyer, &burn_tx_signature)
    .map_err(|e| e.to_string())?;

  #[cfg(feature = "bkspc-devnet")]
  if let Some(mint) = result
    .get("nftTransferred")
    .and_then(|n| n.get("mintAddress"))
    .and_then(|m| m.as_str())
  {
    if let Ok(Some(tx)) =
      nft_mint::transfer_nft_custodial_to_buyer(&buyer_solana_address, mint)
    {
      if let Some(obj) = result
        .get_mut("nftTransferred")
        .and_then(|v| v.as_object_mut())
      {
        obj.insert("onChain".to_string(), serde_json::json!(true));
        obj.insert("transferTx".to_string(), serde_json::json!(tx));
      }
      if let Some(applied) = result.get_mut("applied").and_then(|v| v.as_object_mut()) {
        if let Some(nft) = applied
          .get_mut("nftTransferred")
          .and_then(|v| v.as_object_mut())
        {
          nft.insert("onChain".to_string(), serde_json::json!(true));
          nft.insert("transferTx".to_string(), serde_json::json!(tx));
        }
      }
    }
  }

  {
    let listing = &result;
    if listing["isNft"].as_bool().unwrap_or(false) {
      let has_relays = state.relay_manager.lock().unwrap().relay_count() > 0;
      if has_relays {
        if let Some(keys) = user_nostr_keys_for_publish(&state, &buyer, "BKSPC NFT purchase") {
          let content = format!("Purchased NFT via BKSPC burn: {}", listing["itemType"]);
          let tags: Vec<Vec<String>> = vec![
            vec!["t".to_string(), "blkspace".to_string()],
            vec!["id".to_string(), listing_id.to_string()],
            vec!["burn_tx".to_string(), burn_tx_signature.clone()],
          ];
          let client = state.relay_manager.lock().unwrap().client().clone();
          if let Ok(rt) = tokio::runtime::Runtime::new() {
            let _ = rt.block_on(async {
              use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
              let ntags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
              let event = EventBuilder::new(Kind::Custom(30081), &content)
                .tags(ntags)
                .sign(&keys)
                .await
                .map_err(|e| format!("Nostr sign: {}", e))?;
              let _ = client.send_event(event).await;
              Ok::<_, String>(())
            });
          }
        }
      }
    }
    publish_profile_if_purchase_applied(&state, &buyer, &result);
  }

  Ok(result)
  }
}

// ─── Post Commands ───────────────────────────────────────

#[tauri::command]
fn list_posts(
  state: State<AppState>,
  town: Option<String>,
  current_user: Option<String>,
  limit: Option<i64>,
  before_id: Option<i64>,
) -> Result<PaginatedPosts, String> {
  state
    .db
    .list_posts(
      town.as_deref(),
      current_user.as_deref(),
      limit.or(Some(db::DEFAULT_POST_PAGE_SIZE)),
      before_id,
    )
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_hosted_replies(state: State<AppState>, post_id: i64) -> Result<Vec<db::HostedReply>, String> {
  let post_uid = state
    .db
    .post_uid_for_display_id(post_id)
    .map_err(|e| format!("Could not resolve post identity: {e}"))?;
  state.db.list_hosted_replies(&post_uid)
}

#[tauri::command]
fn get_post(state: State<AppState>, id: i64, current_user: Option<String>) -> Result<Option<Post>, String> {
  if id < 0 {
    return state.db.get_hosted_post(id);
  }
  state.db.get_post(id, current_user.as_deref()).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn build_post_nostr_tags(
  state: &AppState,
  town_tag: &str,
  channel_id: &str,
  media_hashes: &[String],
) -> Vec<Vec<String>> {
  // Dual-tag mesh: local yard + platform intranet backbone.
  // All 100+ HBCUs publish to the same `hbcu-intranet` wire on shared relays;
  // `hbcu-town:<id>` keeps campus feeds partitionable without O(N²) links.
  let mut tags: Vec<Vec<String>> = vec![
    vec!["t".to_string(), format!("hbcu-town:{}", town_tag)],
    vec!["t".to_string(), PLATFORM_APP_TAG.to_string()],
    vec!["t".to_string(), PLATFORM_INTRANET_TAG.to_string()],
  ];
  if !channel_id.is_empty() {
    tags.push(vec![
      "t".to_string(),
      format!("blkspace:channel:{}", channel_id),
    ]);
    tags.push(vec![
      "g".to_string(),
      format!("{}:{}", town_tag, channel_id),
    ]);
  }
  for hash in media_hashes {
    if let Ok(Some(rec)) = state.db.get_blob_record(hash) {
      let cid = rec.cid.as_deref().unwrap_or(hash.as_str());
      tags.push(vec![
        "imeta".to_string(),
        format!("url blob://{}", hash),
        format!("m {}", rec.mime_type),
        format!("x {}", hash),
        format!("cid {}", cid),
      ]);
    } else {
      tags.push(vec![
        "imeta".to_string(),
        format!("url blob://{}", hash),
        format!("x {}", hash),
      ]);
    }
  }
  tags
}

/// Sign the Nostr text note for a local post exactly once.
///
/// Returns `(event_id, event_json)`. If this post already has a signed event in
/// the durable outbox, that event is reused, so the id published to relays stays
/// stable across offline replays and manual retries.
fn sign_post_nostr_event(
  state: &AppState,
  author_handle: &str,
  post_id: i64,
  content: &str,
  town_tag: &str,
  channel_id: &str,
  media_hashes: &[String],
) -> Option<(String, String)> {
  if let Ok(Some(existing)) = state.db.nostr_event_for_post(post_id) {
    return Some(existing);
  }
  let user_keys = user_nostr_keys_for_publish(state, author_handle, "post publish")?;
  let tag_vecs = build_post_nostr_tags(state, town_tag, channel_id, media_hashes);
  let runtime = tokio::runtime::Runtime::new().ok()?;
  runtime.block_on(async {
    use nostr_sdk::prelude::{EventBuilder, Tag};
    let nostr_tags: Vec<Tag> = tag_vecs
      .iter()
      .filter_map(|t| Tag::parse(t.clone()).ok())
      .collect();
    let event = EventBuilder::text_note(content)
      .tags(nostr_tags)
      .sign(&user_keys)
      .await
      .ok()?;
    let event_id = event.id.to_hex();
    let event_json = serde_json::to_string(&event).ok()?;
    Some((event_id, event_json))
  })
}

/// Republish a stored signed event. `Ok` only when a relay acknowledged it.
fn send_nostr_event(state: &AppState, event_json: &str) -> Result<String, String> {
  use nostr_sdk::prelude::{Event, JsonUtil};
  let event = Event::from_json(event_json.as_bytes())
    .map_err(|e| format!("Stored Nostr event unreadable: {}", e))?;
  let (client, relay_count) = {
    let guard = state.relay_manager.lock().unwrap();
    (guard.client_clone(), guard.relay_count())
  };
  if relay_count == 0 {
    return Err("No Nostr relays connected".into());
  }
  let event_id = event.id.to_hex();
  let runtime =
    tokio::runtime::Runtime::new().map_err(|e| format!("Relay runtime failed: {}", e))?;
  runtime
    .block_on(async { client.send_event(event).await })
    .map_err(|e| format!("Publish failed: {}", e))?;
  Ok(event_id)
}

/// Durable publish path: sign once, persist to the outbox, then attempt delivery.
///
/// The signed event is committed locally *before* any relay is contacted, so a
/// relay outage, an offline post, or a crash mid-publish cannot lose the event.
/// Failures leave the exact event queued for `flush_offline_queue` to retry; the
/// same event id is republished every time, never a fresh one.
fn publish_post_to_nostr(
  state: &AppState,
  author_handle: &str,
  post_id: i64,
  content: &str,
  town_tag: &str,
  channel_id: &str,
  media_hashes: &[String],
) {
  let Some((event_id, event_json)) = sign_post_nostr_event(
    state,
    author_handle,
    post_id,
    content,
    town_tag,
    channel_id,
    media_hashes,
  ) else {
    log::warn!("Nostr post signing skipped for {author_handle} (post {post_id})");
    return;
  };

  if let Err(error) = state.db.store_nostr_event_json(&event_id, &event_json) {
    log::warn!("Signed Nostr event store failed for post {post_id}: {error}");
  }
  if let Err(error) = state.db.queue_nostr_event(&event_id, post_id, author_handle, &event_json) {
    log::warn!("Nostr outbox enqueue failed for post {post_id}: {error}");
    return;
  }

  // Drop the relay lock before `send_nostr_event` takes it again.
  let relays_connected = { state.relay_manager.lock().unwrap().relay_count() };
  if relays_connected == 0 {
    log::info!("Nostr event {event_id} queued; no relays connected yet");
    return;
  }

  match send_nostr_event(state, &event_json) {
    Ok(sent_event_id) => {
      if let Err(error) = state.db.ack_nostr_outbox(&sent_event_id, post_id) {
        log::warn!("Nostr outbox ack failed for {sent_event_id}: {error}");
      }
    }
    Err(error) => {
      log::warn!("Nostr publish deferred for {author_handle} (post {post_id}): {error}")
    }
  }
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NostrOutboxFlushResult {
  synced: i64,
  failed: i64,
  pending: i64,
}

/// Republish queued signed events for one account.
///
/// Retries only stored event ids, so a relay never sees two events for a post.
/// With no relays connected the queue is left untouched for the next flush.
fn flush_nostr_outbox(state: &AppState, handle: &str) -> NostrOutboxFlushResult {
  let pending_now = state.db.count_nostr_outbox(handle).unwrap_or(0);
  let mut synced = 0i64;
  let mut failed = 0i64;

  let relays_connected = { state.relay_manager.lock().unwrap().relay_count() };
  if relays_connected == 0 {
    return NostrOutboxFlushResult {
      synced,
      failed,
      pending: pending_now,
    };
  }

  let due = match state.db.due_nostr_outbox(handle, 20) {
    Ok(items) => items,
    Err(error) => {
      log::warn!("Nostr outbox read failed for {handle}: {error}");
      return NostrOutboxFlushResult {
        synced,
        failed,
        pending: pending_now,
      };
    }
  };

  for item in due {
    match send_nostr_event(state, &item.event_json) {
      Ok(event_id) => {
        if let Err(error) = state.db.ack_nostr_outbox(&event_id, item.local_post_id) {
          log::warn!("Nostr outbox ack failed for {event_id}: {error}");
        } else {
          synced += 1;
        }
      }
      Err(error) => {
        if let Err(write_error) = state.db.mark_nostr_outbox_retry(&item.event_id, &error) {
          log::warn!(
            "Nostr outbox retry record failed for {}: {write_error}",
            item.event_id
          );
        }
        log::warn!("Nostr outbox retry failed for {}: {error}", item.event_id);
        failed += 1;
      }
    }
  }

  let pending = state.db.count_nostr_outbox(handle).unwrap_or(pending_now);
  NostrOutboxFlushResult {
    synced,
    failed,
    pending,
  }
}

fn queue_hosted_post(
  state: &AppState,
  author_handle: &str,
  post: &Post,
) -> Result<String, String> {
  let keys = load_user_nostr_keys(state, author_handle)?;
  let post_uid = state
    .db
    .post_uid_for_local_post(post.id)
    .map_err(|e| format!("Could not resolve post identity: {e}"))?;
  let payload = portfolio_sync::HostedPostPayload {
    id: portfolio_sync::stable_portfolio_id(&post_uid),
    post_uid: post_uid.clone(),
    author_handle: author_handle.to_string(),
    content: post.content.clone(),
    town_tag: post.town_tag.clone(),
    channel_id: post.channel_id.clone(),
    media_blobs: post.media_blobs.clone(),
  };
  let encoded = serde_json::to_string(&payload)
    .map_err(|e| format!("Could not encode hosted post: {e}"))?;
  state.db.queue_hosted_post(
    &post_uid,
    post.id,
    author_handle,
    &keys.public_key().to_hex(),
    &encoded,
  )?;
  Ok(post_uid)
}

#[tauri::command]
fn create_post(
  state: State<AppState>,
  session_token: String,
  content: String,
  town_tag: String,
  channel_id: Option<String>,
  media_hashes: Option<String>,
) -> Result<CreatePostResult, String> {
  let author_handle = check_session_rate_limit(&state, &session_token)?;
  let hashes: Vec<String> = media_hashes
    .map(|j| serde_json::from_str(&j).unwrap_or_default())
    .unwrap_or_default();
  let hashes: Vec<String> = hashes.into_iter().take(10).collect();
  validate_post_body(&content, hashes.len()).map_err(map_err)?;
  validate_town(&town_tag).map_err(map_err)?;
  // Media-only posts need a non-empty body for legacy text validators / UI
  let body = if content.trim().is_empty() && !hashes.is_empty() {
    "📎".to_string()
  } else {
    content
  };
  let ch = channel_id.unwrap_or_default();
  let result = state
    .db
    .create_post(&author_handle, &body, &town_tag, &ch, &hashes)
    .map_err(|e| AppError::from(e).to_string())?;

  if let Err(error) = queue_hosted_post(&state, &author_handle, &result.post) {
    log::warn!("Hosted post queued failed for {author_handle}: {error}");
  }

  publish_post_to_nostr(
    &state,
    &author_handle,
    result.post.id,
    &body,
    &town_tag,
    &ch,
    &hashes,
  );

  Ok(result)
}

/// Pull hosted posts and push this account's durable hosted outbox.
#[tauri::command]
fn sync_portfolio_once(
  state: State<AppState>,
  session_token: String,
  town: Option<String>,
) -> Result<portfolio_sync::PortfolioSyncResult, String> {
  let (handle, session_pubkey) = get_session_info(&state, &session_token)?;
  let keys = load_user_nostr_keys(&state, &handle)?;
  if keys.public_key().to_hex() != session_pubkey {
    return Err("Stored key does not match the signed-in identity.".into());
  }
  let _guard = state.portfolio_sync_lock.lock().unwrap();
  portfolio_sync::sync_once(
    &state.db,
    &state.blob_store,
    &state.key_store,
    &session_pubkey,
    town.as_deref().unwrap_or("tsu"),
  )
}

/// Flush idempotent social actions and refresh viewer-aware hosted state.
#[tauri::command]
fn sync_social_once(
  state: State<AppState>,
  session_token: String,
  town: Option<String>,
) -> Result<portfolio_sync::SocialSyncResult, String> {
  let (handle, session_pubkey) = get_session_info(&state, &session_token)?;
  let _guard = state.portfolio_sync_lock.lock().unwrap();
  portfolio_sync::sync_social_once(
    &state.db,
    &state.key_store,
    &handle,
    &session_pubkey,
    town.as_deref().unwrap_or("tsu"),
  )
}

#[tauri::command]
fn list_hosted_posts(
  state: State<AppState>,
  town: Option<String>,
  limit: Option<i64>,
) -> Result<Vec<Post>, String> {
  state
    .db
    .list_hosted_posts(town.as_deref(), limit.unwrap_or(100))
}

#[tauri::command]
fn get_hosted_post(state: State<AppState>, post_id: i64) -> Result<Option<Post>, String> {
  state.db.get_hosted_post(post_id)
}

#[tauri::command]
fn get_user_posts(state: State<AppState>, handle: String, current_user: Option<String>) -> Result<Vec<Post>, String> {
  validate_handle(&handle).map_err(map_err)?;
  state.db.get_user_posts(&handle, current_user.as_deref()).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn get_trending_feed(state: State<AppState>, current_user: Option<String>) -> Result<Vec<Post>, String> {
  state.db.get_trending_feed(current_user.as_deref()).map_err(|e| AppError::from(e).to_string())
}

// ─── Reply Commands ──────────────────────────────────────

#[tauri::command]
fn list_replies(state: State<AppState>, post_id: i64) -> Result<Vec<Reply>, String> {
  state.db.list_replies(post_id).map_err(|e| AppError::from(e).to_string())
}

fn publish_reply_to_nostr(state: &AppState, author_handle: &str, post_id: i64, content: &str) {
  let has_relays = state.relay_manager.lock().unwrap().relay_count() > 0;
  let user_keys = user_nostr_keys_for_publish(state, author_handle, "reply publish");
  if !has_relays || user_keys.is_none() {
    return;
  }
  let user_keys = user_keys.unwrap();
  let Ok(Some(parent)) = state.db.get_post(post_id, None) else {
    return;
  };
  let town = parent.town_tag.clone();
  let ch = parent.channel_id.clone();
  let nostr_client = state.relay_manager.lock().unwrap().client().clone();
  let content = content.to_string();
  if let Ok(rt) = tokio::runtime::Runtime::new() {
    let result = rt.block_on(async {
      use nostr_sdk::prelude::{Tag, EventBuilder};
      let mut tags: Vec<Vec<String>> = vec![
        vec!["t".to_string(), format!("hbcu-town:{}", town)],
        vec!["t".to_string(), "blkspace".to_string()],
        vec!["e".to_string(), post_id.to_string()],
      ];
      if !ch.is_empty() {
        tags.push(vec![
          "t".to_string(),
          format!("blkspace:channel:{}", ch),
        ]);
      }
      let nostr_tags: Vec<Tag> = tags
        .iter()
        .filter_map(|t| Tag::parse(t.clone()).ok())
        .collect();
      let event = EventBuilder::text_note(&content)
        .tags(nostr_tags)
        .sign(&user_keys)
        .await
        .map_err(|e| format!("Reply sign: {}", e))?;
      nostr_client
        .send_event(event)
        .await
        .map_err(|e| format!("Reply publish: {}", e))?;
      Ok::<_, String>(())
    });
    if let Err(e) = result {
      log::warn!("Nostr reply publish failed for {author_handle}: {e}");
    }
  }
}

#[tauri::command]
fn create_reply(state: State<AppState>, session_token: String, post_id: i64, content: String) -> Result<CreateReplyResult, String> {
  let author_handle = check_session_rate_limit(&state, &session_token)?;
  validate_content(&content).map_err(map_err)?;
  let result = state.db.create_reply(post_id, &author_handle, &content).map_err(|e| AppError::from(e).to_string())?;
  publish_reply_to_nostr(&state, &author_handle, post_id, &content);
  Ok(result)
}

// ─── Like Command ────────────────────────────────────────

#[tauri::command]
fn toggle_like(
  state: State<AppState>,
  session_token: String,
  post_id: i64,
) -> Result<ToggleLikeResult, String> {
  let user_handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .toggle_like(post_id, &user_handle)
    .map_err(|e| AppError::from(e).to_string())
}

// ─── Notification Commands ───────────────────────────────

#[tauri::command]
fn get_notifications(state: State<AppState>, session_token: String) -> Result<Vec<Notification>, String> {
  let user_handle = get_handle_from_session(&state, &session_token)?;
  state.db.get_notifications(&user_handle).map_err(|e| AppError::from(e).to_string())
}

// ─── Wallet Commands ─────────────────────────────────────

#[tauri::command]
fn get_social_notifications(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<db::HostedNotification>, String> {
  let (_, session_pubkey) = get_session_info(&state, &session_token)?;
  state.db.list_hosted_notifications(&session_pubkey)
}

#[tauri::command]
fn mark_social_notifications_read(
  state: State<AppState>,
  session_token: String,
  notification_ids: Vec<String>,
) -> Result<(), String> {
  let (handle, session_pubkey) = get_session_info(&state, &session_token)?;
  let keys = load_user_nostr_keys(&state, &handle)?;
  if keys.public_key().to_hex() != session_pubkey {
    return Err("Stored key does not match the signed-in identity.".into());
  }
  let client = portfolio_sync::PortfolioSyncClient::from_env()?;
  let result = portfolio_sync::mark_notifications_read_once(
    &client,
    &keys,
    &notification_ids,
  )?;
  if notification_ids.is_empty() {
    state
      .db
      .mark_hosted_notifications_read(&session_pubkey)?;
  } else {
    state
      .db
      .mark_hosted_notifications_read_ids(&session_pubkey, &notification_ids)?;
  }
  let _ = result;
  Ok(())
}

#[tauri::command]
fn get_wallet_tx(state: State<AppState>, session_token: String) -> Result<Vec<WalletTx>, String> {
  let user_handle = get_handle_from_session(&state, &session_token)?;
  state.db.get_wallet_tx(&user_handle).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn send_weixbucks(
  state: State<AppState>,
  session_token: String,
  to_handle: String,
  amount: i64,
) -> Result<(i64, i64), String> {
  let user_handle = check_session_rate_limit(&state, &session_token)?;
  validate_handle(&to_handle).map_err(map_err)?;
  if to_handle == user_handle {
    return Err("Cannot send WeixBucks to yourself".to_string());
  }
  let res = state.db.send_weixbucks(&user_handle, &to_handle, amount)
    .map_err(|e| AppError::from(e).to_string())?;

  // Real signed custom kind 30079 (Tip) - Nostr hygiene.
  // Signs with the *sender's* (user_handle) real user key.
  let has_relays = state.relay_manager.lock().unwrap().relay_count() > 0;
  if has_relays {
    if let Some(user_keys) = user_nostr_keys_for_publish(&state, &user_handle, "tip publish") {
      let content = format!("Tip {} WB to @{}", amount, to_handle);
      let tags: Vec<Vec<String>> = vec![
        vec!["t".to_string(), "blkspace".to_string()],
        vec!["t".to_string(), "tip".to_string()],
        vec!["p".to_string(), to_handle.clone()],
        vec!["amount".to_string(), amount.to_string()],
      ];
      let nostr_client = state.relay_manager.lock().unwrap().client().clone();
      if let Ok(rt) = tokio::runtime::Runtime::new() {
        let result = rt.block_on(async {
          use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
          let nostr_tags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
          let event = EventBuilder::new(Kind::Custom(30079), &content)
            .tags(nostr_tags)
            .sign(&user_keys)
            .await
            .map_err(|e| format!("Tip sign failed: {}", e))?;
          nostr_client
            .send_event(event)
            .await
            .map_err(|e| format!("Tip publish: {}", e))?;
          Ok::<_, String>(())
        });
        if let Err(e) = result {
          log::warn!("Nostr tip publish failed for {user_handle}: {e}");
        }
      }
    }
  }

  Ok(res)
}

#[tauri::command]
fn get_tokenomics_policy() -> TokenomicsPolicy {
  TokenomicsPolicy::published()
}

#[tauri::command]
fn submit_economy_appeal(
  state: State<AppState>,
  session_token: String,
  appeal_type: String,
  reason: String,
) -> Result<EconomyAppeal, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .submit_economy_appeal(&handle, &appeal_type, &reason)
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_economy_appeals(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<EconomyAppeal>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .list_economy_appeals(&handle, 20)
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn get_withdraw_eligibility(
  state: State<AppState>,
  session_token: String,
  amount_wb: Option<i64>,
) -> Result<WithdrawEligibility, String> {
  let user_handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .evaluate_withdraw_eligibility(&user_handle, amount_wb)
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn withdraw_to_solana(
  state: State<AppState>,
  session_token: String,
  student_solana_address: String,
  amount_wb: i64,
) -> Result<String, String> {
  let user_handle = check_session_rate_limit(&state, &session_token)?;

  // Refuse BEFORE the balance is touched. A build with no on-chain settlement
  // cannot fulfil a withdrawal, so it must not debit credits — and it must never
  // return a fabricated transaction signature. TransactionHistory renders this
  // value as `Solana <sig>`, so a placeholder here reads to a user as proof of a
  // real transfer.
  #[cfg(not(feature = "bkspc-devnet"))]
  {
    let _ = (&user_handle, &student_solana_address, amount_wb);
    return Err(
      "Solana settlement is not available in this build. No WeixBucks were deducted.".into(),
    );
  }

  #[cfg(feature = "bkspc-devnet")]
  {
    // Basic validation of Solana address (must be 32-44 base58 characters)
    if student_solana_address.len() < 32 || student_solana_address.len() > 44 {
      return Err("Invalid Solana address format".to_string());
    }

    let eligibility = state
      .db
      .evaluate_withdraw_eligibility(&user_handle, Some(amount_wb))
      .map_err(|e| AppError::from(e).to_string())?;
    if !eligibility.eligible {
      return Err(
        eligibility
          .reasons
          .first()
          .cloned()
          .unwrap_or_else(|| "Withdrawal not eligible".into()),
      );
    }

    // Debit principal + published fee, then mint on devnet. If the mint fails the debit
    // is voided and every credit is returned, so a failed settlement never costs the
    // student anything and does not burn a weekly-cap slot or start the cooldown.
    let settlement_fee = calc_platform_fee(amount_wb, WITHDRAW_SETTLEMENT_FEE_BPS);
    let total_debit = amount_wb + settlement_fee;
    let desc = format!(
      "Withdrawn to Solana address: {}... ({} WB settlement + {} WB fee)",
      &student_solana_address[0..8],
      amount_wb,
      settlement_fee,
    );
    let (_new_balance, ledger_row_id) = state
      .db
      .deduct_weix_bucks(&user_handle, total_debit, &desc)
      .map_err(|e| e.to_string())?;

    match bkspc_settlement::mint_settlement_to_recipient(&student_solana_address, amount_wb) {
      Ok(signature) => Ok(signature),
      Err(mint_error) => {
        let refund = state.db.refund_weix_bucks(&user_handle, total_debit, ledger_row_id);
        match refund {
          Ok(balance) => Err(format!(
            "Devnet BKSPC mint failed ({mint_error}). All {total_debit} WeixBucks were returned;              your balance is back to {balance} and no cooldown was started."
          )),
          Err(refund_error) => Err(format!(
            "Devnet BKSPC mint failed ({mint_error}) and the automatic refund also failed              ({refund_error}). Ledger row {ledger_row_id} still holds your {total_debit}              WeixBucks — file an economy appeal quoting that row."
          )),
        }
      }
    }
  }
}

#[tauri::command]
fn get_bkspc_settlement_status() -> serde_json::Value {
  #[cfg(feature = "bkspc-devnet")]
  {
    let status = bkspc_settlement::settlement_status();
    return serde_json::to_value(status).unwrap_or_else(|_| serde_json::json!({ "wired": false }));
  }
  #[cfg(not(feature = "bkspc-devnet"))]
  {
    serde_json::json!({
      "wired": false,
      "reason": "Build without bkspc-devnet feature (cargo build --features bkspc-devnet)"
    })
  }
}

// ─── Network & Relay Commands ───────────────────────────

#[tauri::command]
fn get_network_stats(state: State<AppState>) -> Result<NetworkStats, String> {
  state.db.get_network_stats().map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_relays(state: State<AppState>) -> Result<Vec<Relay>, String> {
  state.db.list_relays().map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn get_recent_activity(state: State<AppState>) -> Result<Vec<serde_json::Value>, String> {
  state.db.get_recent_activity().map_err(|e| AppError::from(e).to_string())
}

// ─── Community Commands ──────────────────────────────────

#[tauri::command]
fn get_communities(state: State<AppState>) -> Vec<Community> {
  state.db.get_communities()
}

#[tauri::command]
fn get_community(state: State<AppState>, id: String) -> Option<Community> {
  state.db.get_community(&id)
}

/// Full HBCU catalog from SQLite (103 public + private).
#[tauri::command]
fn list_hbcus(
  state: State<AppState>,
  query: Option<String>,
  state_filter: Option<String>,
  control: Option<String>,
) -> Result<Vec<HbcuRow>, String> {
  state
    .db
    .list_hbcus(
      query.as_deref(),
      state_filter.as_deref(),
      control.as_deref(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_hbcu(state: State<AppState>, id: String) -> Result<Option<HbcuRow>, String> {
  state.db.get_hbcu(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn count_hbcus(state: State<AppState>) -> Result<i64, String> {
  state.db.count_hbcus().map_err(|e| e.to_string())
}

// ─── ProjectConnectBKSPC (credibility layer) ─────────────

#[tauri::command]
fn connect_list_orgs(
  state: State<AppState>,
  org_type: Option<String>,
) -> Result<Vec<connect::ConnectOrg>, String> {
  state
    .db
    .connect_list_orgs(org_type.as_deref())
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_get_org(
  state: State<AppState>,
  id: String,
) -> Result<Option<connect::ConnectOrg>, String> {
  state.db.connect_get_org(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_create_org(
  state: State<AppState>,
  session_token: String,
  name: String,
  org_type: String,
  yard_id: String,
  description: String,
) -> Result<connect::ConnectOrg, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  let slug = name
    .to_lowercase()
    .chars()
    .map(|c| if c.is_alphanumeric() { c } else { '-' })
    .collect::<String>()
    .trim_matches('-')
    .chars()
    .take(40)
    .collect::<String>();
  let id = format!("org_{}", uuid::Uuid::new_v4().simple());
  let slug = if slug.is_empty() {
    id.clone()
  } else {
    format!("{}-{}", slug, &id[id.len().saturating_sub(6)..])
  };
  state
    .db
    .connect_create_org(
      &id,
      &slug,
      &name,
      &org_type,
      &yard_id,
      &description,
      &handle,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_list_opportunities(
  state: State<AppState>,
  org_id: Option<String>,
  org_type: Option<String>,
) -> Result<Vec<connect::ConnectOpportunity>, String> {
  state
    .db
    .connect_list_opportunities(org_id.as_deref(), org_type.as_deref())
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_get_opportunity(
  state: State<AppState>,
  id: i64,
) -> Result<Option<connect::ConnectOpportunity>, String> {
  state
    .db
    .connect_get_opportunity(id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_create_opportunity(
  state: State<AppState>,
  session_token: String,
  org_id: String,
  title: String,
  description: String,
  duration_text: String,
  tags_json: String,
) -> Result<connect::ConnectOpportunity, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .connect_create_opportunity(
      &org_id,
      &title,
      &description,
      &duration_text,
      &tags_json,
      &handle,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_express_interest(
  state: State<AppState>,
  session_token: String,
  opportunity_id: i64,
  message: String,
  skills_snapshot: String,
  classification: String,
  gpa: Option<String>,
  gpa_shared: Option<bool>,
) -> Result<connect::ConnectInterest, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  let share = gpa_shared.unwrap_or(false);
  let gpa_val = gpa.unwrap_or_default();
  state
    .db
    .connect_express_interest(
      opportunity_id,
      &handle,
      &message,
      &skills_snapshot,
      &classification,
      if share { &gpa_val } else { "" },
      share,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_list_interests(
  state: State<AppState>,
  opportunity_id: i64,
) -> Result<Vec<connect::ConnectInterest>, String> {
  state
    .db
    .connect_list_interests(opportunity_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_inbox(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<connect::ConnectInterest>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.connect_inbox(&handle).map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_my_interests(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<connect::ConnectInterest>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .connect_my_interests(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_set_interest_status(
  state: State<AppState>,
  session_token: String,
  interest_id: i64,
  status: String,
) -> Result<(), String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .connect_set_interest_status(interest_id, &handle, &status)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_complete_interest(
  state: State<AppState>,
  session_token: String,
  interest_id: i64,
  note: String,
) -> Result<(), String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .connect_complete_interest(interest_id, &handle, &note)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn send_secure_dm(
  state: State<AppState>,
  session_token: String,
  to_handle: String,
  body: String,
  phi_ack: bool,
  ethical_ack: bool,
) -> Result<secure_dm::SecureDmMessage, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .send_secure_dm(&handle, &to_handle, &body, phi_ack, ethical_ack)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_secure_dm_threads(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<secure_dm::SecureDmThread>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .list_secure_dm_threads(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_secure_dm_messages(
  state: State<AppState>,
  session_token: String,
  peer_handle: String,
) -> Result<Vec<secure_dm::SecureDmMessage>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .list_secure_dm_messages(&handle, &peer_handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn block_secure_dm(
  state: State<AppState>,
  session_token: String,
  peer_handle: String,
) -> Result<(), String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .block_secure_dm(&handle, &peer_handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn upsert_institutional_claim(
  state: State<AppState>,
  session_token: String,
  institution: String,
  role: String,
  email_domain: String,
  claim_level: String,
  no_phi_ack: bool,
  ethical_ack: bool,
  contact_email: String,
) -> Result<(), String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .upsert_institutional_claim(
      &handle,
      &institution,
      &role,
      &email_domain,
      &claim_level,
      no_phi_ack,
      ethical_ack,
      &contact_email,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn connect_yard_cred(
  state: State<AppState>,
  handle: String,
) -> Result<connect::YardCred, String> {
  state
    .db
    .connect_yard_cred(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_channels(state: State<AppState>, community_id: String) -> Vec<db::Channel> {
  state.db.list_channels(&community_id)
}

#[tauri::command]
fn list_posts_for_channel(state: State<AppState>, channel_id: String, current_user: Option<String>) -> Result<Vec<Post>, String> {
  state.db.list_posts_for_channel(&channel_id, current_user.as_deref()).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn create_channel(
  state: State<AppState>,
  session_token: String,
  community_id: String,
  name: String,
  description: Option<String>,
) -> Result<db::Channel, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  if name.trim().is_empty() {
    return Err("Channel name required".to_string());
  }
  // Must be a yard member (or community Admin/Mod) to create channels
  let is_member = state
    .db
    .is_yard_member(&handle, &community_id)
    .map_err(|e| e.to_string())?;
  if !is_member {
    let role = state
      .db
      .get_community_role(&community_id, &handle)
      .unwrap_or_default();
    let elevated = role.eq_ignore_ascii_case("Admin") || role.eq_ignore_ascii_case("Yard Mod");
    if !elevated {
      return Err("Join this yard before creating a channel".to_string());
    }
  }
  let id = name.trim().trim_start_matches('#').to_lowercase().replace(|c: char| !c.is_alphanumeric() && c != '-', "-");
  let desc = description.unwrap_or_default();
  state.db.create_channel(&community_id, &id, &name, &desc).map_err(|e| e.to_string())
}

// ─── Relay Networking Commands ───────────────────────────

#[tauri::command]
fn connect_to_relay(state: State<AppState>, session_token: String, url: String, name: String, town: String) -> Result<String, String> {
  get_handle_from_session(&state, &session_token)?;
  let url_trimmed = url.trim().to_string();
  if !url_trimmed.starts_with("wss://") && !url_trimmed.starts_with("ws://") {
    return Err("Relay URL must start with wss:// or ws://".to_string());
  }
  let url_for_conn = url_trimmed.clone();
  let town_for_conn = town.clone();
  let name_for_conn = name.clone();
  let mut manager = state.relay_manager.lock().unwrap();
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  let latency = rt.block_on(async {
    manager.add_relay(&url_for_conn).await?;
    manager.connect_relay(&url_for_conn).await?;
    let health = manager.check_health(&url_for_conn).await.ok();
    manager.register_connection(url_for_conn.clone(), health);
    Ok::<_, String>(health)
  })?;
  state.db.upsert_relay_connection(&url_trimmed, &name_for_conn, &town_for_conn, "connected")
    .map_err(|e| format!("DB error: {}", e))?;
  match latency {
    Some(ms) => Ok(format!("Connected to {} (latency: {}ms)", url_trimmed, ms)),
    None => Ok(format!("Connected to {} (health check failed)", url_trimmed)),
  }
}

#[tauri::command]
fn check_relay_health(state: State<AppState>, url: String) -> Result<(bool, Option<u64>), String> {
  let url_trimmed = url.trim().to_string();
  let manager = state.relay_manager.lock().unwrap();
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  let latency = rt.block_on(async {
    manager.check_health(&url_trimmed).await.ok()
  });
  match latency {
    Some(ms) => Ok((true, Some(ms))),
    None => Ok((false, None)),
  }
}

#[tauri::command]
fn connect_to_default_relays(state: State<AppState>) -> Result<Vec<String>, String> {
  let mut manager = state.relay_manager.lock().unwrap();
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  let connected = rt.block_on(async { manager.connect_to_default_relays().await })?;
  for url in &connected {
    let _ = state.db.upsert_relay_connection(url, "Public", "global", "connected");
  }
  Ok(connected)
}

#[tauri::command]
fn disconnect_from_relay(state: State<AppState>, session_token: String, url: String) -> Result<String, String> {
  get_handle_from_session(&state, &session_token)?;
  let url_trimmed = url.trim().to_string();
  let mut manager = state.relay_manager.lock().unwrap();
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  rt.block_on(async {
    manager.disconnect_relay(&url_trimmed).await?;
    manager.remove_connection(&url_trimmed);
    Ok::<_, String>(())
  })?;
  state.db.upsert_relay_connection(&url_trimmed, "", "", "disconnected")
    .map_err(|e| format!("DB error: {}", e))?;
  Ok(format!("Disconnected from {}", url_trimmed))
}

#[tauri::command]
fn get_relay_statuses(state: State<AppState>) -> Vec<RelayStatus> {
  state.relay_manager.lock().unwrap().get_statuses()
}

#[tauri::command]
fn list_relay_connections(state: State<AppState>) -> Result<Vec<RelayConnectionRecord>, String> {
  state.db.list_relay_connections().map_err(|e| e.to_string())
}

#[tauri::command]
fn sync_town_events(
  state: State<AppState>,
  session_token: String,
  town: String,
) -> Result<Vec<NostrEventData>, String> {
  get_handle_from_session(&state, &session_token)?;
  let town_tag = normalize_subscription_tag(&town);
  let town_id = town_id_from_tag(&town_tag);
  let feed_cursor = state.db.relay_feed_cursor(&town_id).unwrap_or(0);
  let mut manager = state.relay_manager.lock().unwrap();
  if manager.relay_count() == 0 {
    return Err("No relays connected. Connect to a relay first.".to_string());
  }
  // Platform tags have no yard constraint on ingest
  let relay_town = if town_tag == PLATFORM_INTRANET_TAG || town_tag == PLATFORM_APP_TAG {
    None
  } else {
    Some(town_id.as_str())
  };
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  rt.block_on(async {
    let now = std::time::SystemTime::now()
      .duration_since(std::time::UNIX_EPOCH)
      .unwrap_or_default()
      .as_secs();
    let catch_up = if feed_cursor > 0 {
      feed_cursor as u64
    } else {
      now.saturating_sub(3600)
    };
    let subscribe_since = if feed_cursor > 0 { feed_cursor as u64 } else { 3600 };
    manager.subscribe_tag_filter("t", &town_tag, subscribe_since).await?;
    let filter = nostr_sdk::prelude::Filter::new()
      .custom_tag(
        nostr_sdk::prelude::SingleLetterTag::lowercase(nostr_sdk::prelude::Alphabet::T),
        vec![town_tag.as_str()],
      )
      .since(nostr_sdk::prelude::Timestamp::from_secs(catch_up));
    let events = manager.sync_recent(filter, 5).await?;

    for event in &events {
      if event.event_json.is_empty() {
        continue;
      }
      let _ = ingest_validated_relay_event(&state, &event.event_json, "synced", relay_town);
    }
    Ok(events)
  })
}

#[tauri::command]
fn list_relay_events(
  state: State<AppState>,
  session_token: String,
  limit: Option<i64>,
  kind_filter: Option<i64>,
) -> Result<Vec<RelayEventRecord>, String> {
  let _handle = get_handle_from_session(&state, &session_token)?;
  state.db.list_relay_events(limit.unwrap_or(50), kind_filter)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_relay_events_with_consensus(
  state: State<AppState>,
  session_token: String,
  limit: Option<i64>,
  kind_filter: Option<i64>,
  min_relays: Option<usize>,
) -> Result<Vec<serde_json::Value>, String> {
  let _handle = get_handle_from_session(&state, &session_token)?;
  state.db.list_relay_events_with_consensus(limit.unwrap_or(50), kind_filter, min_relays.unwrap_or(2))
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn subscribe_to_town(state: State<AppState>, session_token: String, town: String) -> Result<(), String> {
  get_handle_from_session(&state, &session_token)?;
  let town_tag = normalize_subscription_tag(&town);
  let mut subs = state.relay_town_subscriptions.lock().unwrap();
  if !subs.contains(&town_tag) {
    subs.push(town_tag);
  }
  Ok(())
}

#[tauri::command]
fn unsubscribe_from_town(state: State<AppState>, session_token: String, town: String) -> Result<(), String> {
  get_handle_from_session(&state, &session_token)?;
  let town_tag = normalize_subscription_tag(&town);
  let mut subs = state.relay_town_subscriptions.lock().unwrap();
  subs.retain(|t| t != &town_tag);
  Ok(())
}

#[tauri::command]
fn list_subscribed_towns(state: State<AppState>) -> Vec<String> {
  state.relay_town_subscriptions.lock().unwrap().clone()
}

/// Join the HBCU intranet backbone: platform tags + optional home yard.
/// Does **not** open 100 pairwise yard links — one shared wire + local yard filter.
#[tauri::command]
fn join_hbcu_intranet(
  state: State<AppState>,
  session_token: String,
  home_yard: Option<String>,
) -> Result<Vec<String>, String> {
  get_handle_from_session(&state, &session_token)?;
  let mut subs = state.relay_town_subscriptions.lock().unwrap();
  for tag in [PLATFORM_INTRANET_TAG, PLATFORM_APP_TAG] {
    let t = tag.to_string();
    if !subs.contains(&t) {
      subs.push(t);
    }
  }
  if let Some(yard) = home_yard {
    let y = yard.trim();
    if !y.is_empty() {
      let town_tag = format_hbcu_town_tag(y);
      if !subs.contains(&town_tag) {
        subs.push(town_tag);
      }
    }
  }
  Ok(subs.clone())
}

/// Intranet mesh status for UI / Sync Test.
#[tauri::command]
fn get_hbcu_intranet_status(state: State<AppState>) -> serde_json::Value {
  let subs = state.relay_town_subscriptions.lock().unwrap().clone();
  let relay_count = state.relay_manager.lock().unwrap().relay_count();
  let has_intranet = subs.iter().any(|s| s == PLATFORM_INTRANET_TAG || s == PLATFORM_APP_TAG);
  let yard_subs: Vec<String> = subs
    .iter()
    .filter(|s| s.starts_with("hbcu-town:"))
    .cloned()
    .collect();
  serde_json::json!({
    "connected": relay_count > 0 && has_intranet,
    "relayCount": relay_count,
    "hasIntranetTag": has_intranet,
    "subscriptions": subs,
    "yardSubscriptions": yard_subs,
    "platformTags": [PLATFORM_INTRANET_TAG, PLATFORM_APP_TAG],
    "model": "shared-relay-intranet",
    "description": "All HBCU yards share public Nostr relays. Posts carry t:hbcu-intranet + t:hbcu-town:<id>. Bridge reads intranet; home yard filters campus feed."
  })
}

#[tauri::command]
fn list_combined_feed(state: State<AppState>, town: Option<String>, current_user: Option<String>) -> Result<Vec<CrossTownEvent>, String> {
  state.db.list_combined_feed(town.as_deref(), current_user.as_deref()).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn publish_relay_list(state: State<AppState>, session_token: String) -> Result<String, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  let keys = user_nostr_keys_for_publish(&state, &handle, "NIP-65 relay list publish")
    .ok_or("No Nostr signing key stored — cannot publish relay list")?;
  let client = state.relay_manager.lock().unwrap().client_clone();
  let connections = state.db.list_relay_connections()
    .map_err(|e| e.to_string())?;
  if connections.is_empty() {
    return Err("No relay connections to publish".to_string());
  }
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  rt.block_on(async {
    use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
    let mut tags: Vec<Tag> = Vec::new();
    for conn in &connections {
      if let Ok(tag) = Tag::parse(vec!["r".to_string(), conn.url.clone(), "write".to_string()]) {
        tags.push(tag);
      }
    }
    let event = EventBuilder::new(Kind::RelayList, "")
      .tags(tags)
      .sign(&keys)
      .await
      .map_err(|e| format!("Signing failed: {}", e))?;
    let event_id_hex = event.id.to_hex();
    let event_json = serde_json::to_string(&event)
      .map_err(|e| format!("Serialize failed: {}", e))?;
    client
      .send_event(event)
      .await
      .map_err(|e| format!("Publish failed: {}", e))?;

    let _ = ingest_validated_relay_event(&state, &event_json, "self-published", None);

    Ok(event_id_hex)
  })
}

#[tauri::command]
fn fetch_user_relay_list(state: State<AppState>, session_token: String, pubkey: String) -> Result<Vec<String>, String> {
  get_handle_from_session(&state, &session_token)?;
  let pubkey = pubkey.trim().to_string();
  if pubkey.len() != 64 {
    return Err("Invalid pubkey — expected 64 hex characters".to_string());
  }

  ensure_default_relays_connected(&state)?;
  let client = state.relay_manager.lock().unwrap().client_clone();
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  let live_urls = rt.block_on(async {
    let fetched =
      RelayManager::fetch_relay_list_event_on_client(&client, &pubkey, 15).await?;
    if let Some(event_data) = fetched {
      if !event_data.event_json.is_empty() {
        let _ = ingest_validated_relay_event(&state, &event_data.event_json, "nip65-fetch", None);
      }
      let urls = RelayManager::relay_urls_from_tags(&event_data.tags);
      if !urls.is_empty() {
        return Ok::<_, String>(urls);
      }
    }
    Ok(Vec::new())
  })?;

  if !live_urls.is_empty() {
    return Ok(live_urls);
  }
  Ok(state.db.get_relay_list_from_tags(&pubkey))
}

/// Seeds Jane Doe with a NIP-65 relay list in SQLite and returns a viewer session (e2e only).
#[tauri::command]
fn e2e_prepare_profile_relay_fixture(state: State<AppState>) -> Result<serde_json::Value, String> {
  #[cfg(not(feature = "e2e-testing"))]
  {
    let _ = state;
    return Err("e2e_prepare_profile_relay_fixture is only available in e2e builds".to_string());
  }

  #[cfg(feature = "e2e-testing")]
  {
    const JANE_PUBKEY: &str =
      "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890";
    const VIEWER_PUBKEY: &str =
      "1111111111111111111111111111111111111111111111111111111111111111";

    state
      .db
      .set_user_pubkey("jane_doe", JANE_PUBKEY)
      .map_err(|e| e.to_string())?;

    let tags = serde_json::json!([
      ["r", "wss://relay.snort.social"],
      ["r", "wss://nos.lol", "read"]
    ]);
    let now = chrono::Utc::now().timestamp();
    state
      .db
      .insert_relay_event(
        "e2e_jane_nip65_fixture",
        "e2e-fixture",
        10002,
        JANE_PUBKEY,
        "",
        &tags.to_string(),
        now,
      )
      .map_err(|e| e.to_string())?;

    let token = generate_token();
    let mut sessions = state.sessions.lock().unwrap();
    sessions.insert(
      token.clone(),
      SessionInfo {
        handle: "demo_user".to_string(),
        pubkey: VIEWER_PUBKEY.to_string(),
        created_at: Instant::now(),
      },
    );

    Ok(serde_json::json!({
      "sessionToken": token,
      "viewerPubkey": VIEWER_PUBKEY,
      "profileHandle": "jane_doe",
      "profilePubkey": JANE_PUBKEY,
    }))
  }
}

/// Kind 1063 blob metadata on relays. Returns `Ok(None)` when relays or keys are unavailable.
fn publish_blob_announce(
  state: &AppState,
  author_handle: &str,
  hash: &str,
  cid: Option<&str>,
  filename: &str,
) -> Result<Option<String>, String> {
  if state.relay_manager.lock().unwrap().relay_count() == 0 {
    return Ok(None);
  }
  let user_keys = match user_nostr_keys_for_publish(state, author_handle, "blob announce publish") {
    Some(k) => k,
    None => return Ok(None),
  };
  validate_blob_hash(hash)?;
  let mime = mime_from_filename(filename);
  let client = state.relay_manager.lock().unwrap().client_clone();
  let hash = hash.to_string();
  let filename = filename.to_string();
  let cid = cid.map(|c| c.to_string());
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  rt.block_on(async {
    use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
    let mut tag_vecs = vec![
      vec!["url".to_string(), format!("blob://{}", hash)],
      vec!["m".to_string(), mime],
      vec!["x".to_string(), hash.clone()],
    ];
    if let Some(ref c) = cid {
      tag_vecs.push(vec!["cid".to_string(), c.clone()]);
    }
    let tags: Vec<Tag> = tag_vecs
      .into_iter()
      .filter_map(|t| Tag::parse(t).ok())
      .collect();
    let event = EventBuilder::new(Kind::Custom(1063), &filename)
      .tags(tags)
      .sign(&user_keys)
      .await
      .map_err(|e| format!("Signing failed: {}", e))?;
    let event_id = client
      .send_event(event)
      .await
      .map_err(|e| format!("Publish failed: {}", e))?;
    Ok(Some(event_id.to_hex()))
  })
}

#[tauri::command]
fn announce_blob(state: State<AppState>, session_token: String, hash: String, filename: String) -> Result<String, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  if state.relay_manager.lock().unwrap().relay_count() == 0 {
    return Err("No relays connected".to_string());
  }
  if user_nostr_keys_for_publish(&state, &handle, "blob announce publish").is_none() {
    return Err("No Nostr signing key stored — cannot announce blob".to_string());
  }
  let cid = state
    .db
    .get_blob_record(&hash)
    .ok()
    .flatten()
    .and_then(|r| r.cid);
  match publish_blob_announce(&state, &handle, &hash, cid.as_deref(), &filename)? {
    Some(event_id) => Ok(event_id),
    None => Err("No relays connected".to_string()),
  }
}

#[tauri::command]
fn get_relay_network_stats(state: State<AppState>) -> Result<NetworkStats, String> {
  let mut stats = state.db.get_network_stats().map_err(|e| e.to_string())?;
  let relay_count = state.relay_manager.lock().unwrap().relay_count() as i64;
  stats.online_relays = relay_count;
  stats.total_relays = std::cmp::max(stats.total_relays, relay_count);
  let since = std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .unwrap_or_default()
    .as_secs() - 86400;
  if let Ok(count) = state.db.count_relay_events_since(since as i64) {
    stats.events_last_24h += count;
  }
  Ok(stats)
}

// ─── Trending Gossip (Cross-Town Sync) ───────────────────

#[tauri::command]
fn publish_trending_summary(state: State<AppState>, session_token: String) -> Result<String, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  let stats = state.db.get_network_stats().map_err(|e| e.to_string())?;
  let top_posts: Vec<_> = state.db.get_trending_feed(None).map_err(|e| e.to_string())?.into_iter().take(5).collect();
  
  let summary = serde_json::json!({
    "town": "tsu",
    "week": chrono::Utc::now().format("%Y-%m-%d").to_string(),
    "top_posts": top_posts.iter().map(|p| serde_json::json!({
      "id": p.id,
      "author": p.author_handle,
      "content": p.content.chars().take(100).collect::<String>(),
      "likes": p.likes_count,
      "replies": p.replies_count,
    })).collect::<Vec<_>>(),
    "new_users": stats.total_users,
    "total_events": stats.events_last_24h,
    "weix_bucks_circulating": stats.weix_bucks_in_circulation,
  });
  
  let keys = user_nostr_keys_for_publish(&state, &handle, "trending summary publish")
    .ok_or("No Nostr signing key stored — cannot publish trending summary")?;
  let client = state.relay_manager.lock().unwrap().client_clone();

  if state.relay_manager.lock().unwrap().relay_count() == 0 {
    return Err("No relays connected".to_string());
  }
  
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  rt.block_on(async {
    use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
    let tag = Tag::parse(vec!["t".to_string(), "hbcu-town:tsu".to_string()]).ok();
    let event = EventBuilder::new(Kind::Custom(1030), summary.to_string())
      .tags(tag.into_iter().collect::<Vec<_>>())
      .sign(&keys)
      .await
      .map_err(|e| format!("Signing failed: {}", e))?;
    let event_id = client.send_event(event)
      .await
      .map_err(|e| format!("Publish failed: {}", e))?;
    Ok(event_id.to_hex())
  })
}

#[tauri::command]
fn fetch_trending_summaries(state: State<AppState>, session_token: String, town: String) -> Result<Vec<String>, String> {
  let _handle = get_handle_from_session(&state, &session_token)?;
  let events = state.db.list_relay_events(50, Some(1030)).map_err(|e| e.to_string())?;
  
  let summaries: Vec<String> = events.into_iter()
    .filter(|e| {
      let tags: Vec<Vec<String>> = serde_json::from_str(&e.tags).unwrap_or_default();
      tags.iter().any(|t| t.len() >= 2 && t[0] == "t" && t[1].contains(&town))
    })
    .map(|e| e.content)
    .collect();
  
  Ok(summaries)
}

// ─── Pinning & Content Persistence ─────────────────────

#[tauri::command]
fn pin_content(state: State<AppState>, session_token: String, hash: String) -> Result<bool, String> {
  let pinned_by = get_handle_from_session(&state, &session_token)?;
  validate_blob_hash(&hash)?;
  
  // Check if already pinned
  if state.db.is_pinned(&hash, &pinned_by).map_err(|e| e.to_string())? {
    return Ok(false);
  }
  
  // Pin in database
  let pinned = state.db.pin_blob(&hash, &pinned_by).map_err(|e| e.to_string())?;
  
  #[cfg(feature = "iroh")]
  if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
    let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
    if let Ok(Some(_)) = rt.block_on(iroh.get_blob(&hash)) {
      log::info!("Blob {} pinned by {} (already in Iroh)", hash, pinned_by);
    } else {
      log::warn!("Blob {} not in Iroh, but pinned locally", hash);
    }
  }
  
  Ok(pinned)
}

#[tauri::command]
fn should_pin_content(state: State<AppState>, hash: String) -> Result<bool, String> {
  validate_blob_hash(&hash)?;
  state.db.should_pin(&hash).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_pinned_content(state: State<AppState>, session_token: String) -> Result<Vec<String>, String> {
  let pinned_by = get_handle_from_session(&state, &session_token)?;
  state.db.list_pinned_blobs(&pinned_by).map_err(|e| e.to_string())
}

// ─── Node Rewards (Pinning & Serving) ───────────────────

#[tauri::command]
fn report_pin_serve(state: State<AppState>, session_token: String, hash: String) -> Result<bool, String> {
  let served_by = get_handle_from_session(&state, &session_token)?;
  validate_blob_hash(&hash)?;

  // Telemetry only — no self-serve WB rewards (was free faucet via self-attested serves)
  state.db.record_pin_serve(&hash, &served_by, &served_by).map_err(|e| e.to_string())?;

  let serves_today = state.db.count_serves_today(&served_by).map_err(|e| e.to_string())?;
  if serves_today > 100 {
    return Ok(false); // Daily report cap
  }

  // Optional Nostr report only (no wallet credit)
  let hasr = { state.relay_manager.lock().unwrap().relay_count() > 0 };
  if hasr {
    if let Some(ukeys) = user_nostr_keys_for_publish(&state, &served_by, "pin serve report") {
      let content = format!("Pin serve report for {}", hash);
      let tags: Vec<Vec<String>> = vec![
        vec!["t".to_string(), "blkspace".to_string()],
        vec!["hash".to_string(), hash.clone()],
        vec!["serves".to_string(), "1".to_string()],
      ];
      let nclient = { state.relay_manager.lock().unwrap().client().clone() };
      if let Ok(rt) = tokio::runtime::Runtime::new() {
        let _ = rt.block_on(async {
          use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
          let ntags: Vec<Tag> = tags.iter().filter_map(|t| Tag::parse(t.clone()).ok()).collect();
          let ev = EventBuilder::new(Kind::Custom(30083), &content).tags(ntags).sign(&ukeys).await.map_err(|e| format!("Pin report sign: {}", e))?;
          let _ = nclient.send_event(ev).await;
          Ok::<_, String>(())
        });
      }
    }
  }

  Ok(true)
}

#[tauri::command]
fn claim_node_rewards(state: State<AppState>, session_token: String) -> Result<f64, String> {
  // Self-serve pin rewards disabled until peer-verified serve proofs exist.
  let _handle = get_handle_from_session(&state, &session_token)?;
  Ok(0.0)
}

// ─── Cross-Device Content Sync ──────────────────────────

#[tauri::command]
fn sync_account_content(state: State<AppState>, session_token: String) -> Result<Vec<String>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  
  // Get all media hashes from user's posts
  let hashes = state.db.get_user_media_hashes(&handle).map_err(|e| e.to_string())?;
  
  #[cfg(feature = "iroh")]
  if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
    let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
    
    let mut synced = Vec::new();
    for hash in &hashes {
      let iroh_key = state
        .db
        .get_blob_record(hash)
        .ok()
        .flatten()
        .and_then(|r| r.cid)
        .unwrap_or_else(|| hash.clone());
      match rt.block_on(iroh.get_blob(&iroh_key)) {
        Ok(Some(bytes)) => {
          // Store locally as fallback
          let _ = state.blob_store.store_blob(&bytes);
          synced.push(hash.clone());
          log::info!("Synced blob {} from Iroh (key {})", hash, iroh_key);
        }
        Ok(None) => {
          log::warn!("Blob {} not found in Iroh under key {}", hash, iroh_key);
        }
        Err(e) => {
          log::warn!("Failed to sync blob {} (key {}): {}", hash, iroh_key, e);
        }
      }
    }
    return Ok(synced);
  }
  
  Ok(Vec::new())
}

// ─── Offline Cache ────────────────────────────────────

#[tauri::command]
fn add_to_offline_cache(state: State<AppState>, session_token: String, hash: String, content_type: String, source: String) -> Result<bool, String> {
  let cached_by = get_handle_from_session(&state, &session_token)?;
  validate_blob_hash(&hash)?;
  state.db.add_to_offline_cache(&hash, &cached_by, &content_type, &source).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_from_offline_cache(state: State<AppState>, session_token: String, hash: String) -> Result<bool, String> {
  let cached_by = get_handle_from_session(&state, &session_token)?;
  validate_blob_hash(&hash)?;
  state.db.remove_from_offline_cache(&hash, &cached_by).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_offline_cache(state: State<AppState>, session_token: String) -> Result<Vec<String>, String> {
  let cached_by = get_handle_from_session(&state, &session_token)?;
  state.db.list_offline_cache(&cached_by).map_err(|e| e.to_string())
}

#[tauri::command]
fn prefetch_content(state: State<AppState>, session_token: String, hashes: Vec<String>) -> Result<Vec<String>, String> {
  let cached_by = get_handle_from_session(&state, &session_token)?;
  
  #[cfg(feature = "iroh")]
  if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
    let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
    
    let mut fetched = Vec::new();
    for hash in &hashes {
      let iroh_key = state
        .db
        .get_blob_record(hash)
        .ok()
        .flatten()
        .and_then(|r| r.cid)
        .unwrap_or_else(|| hash.clone());
      match rt.block_on(iroh.get_blob(&iroh_key)) {
        Ok(Some(bytes)) => {
          // Store locally as fallback
          let _ = state.blob_store.store_blob(&bytes);
          // Add to offline cache
          let _ = state.db.add_to_offline_cache(hash, &cached_by, "blob", "prefetched");
          fetched.push(hash.clone());
        }
        _ => {
          log::warn!("Failed to prefetch blob {}", hash);
        }
      }
    }
    return Ok(fetched);
  }
  
  Ok(Vec::new())
}

// ─── Offline Queue ─────────────────────────────────────

#[tauri::command]
fn queue_offline_action(state: State<AppState>, session_token: String, action_type: String, payload: String) -> Result<i64, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.queue_offline_action(&action_type, &payload, &handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_pending_offline_actions(state: State<AppState>, session_token: String) -> Result<Vec<(i64, String, String)>, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.get_pending_offline_actions(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn mark_offline_action_synced(state: State<AppState>, session_token: String, id: i64) -> Result<(), String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state
    .db
    .mark_offline_action_synced_for_handle(id, &handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_synced_offline_actions(state: State<AppState>, session_token: String) -> Result<usize, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.clear_synced_offline_actions(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn count_pending_offline_actions(state: State<AppState>, session_token: String) -> Result<i64, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.count_pending_offline_actions(&handle)
    .map_err(|e| e.to_string())
}

/// Local-first delivery state for the signed Nostr outbox: what is committed
/// locally, what a relay has accepted, and what is still queued.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NostrOutboxStatus {
  /// Signed events still waiting for a relay to accept them.
  pending: i64,
  /// Relays currently connected. Delivery cannot progress while this is 0.
  relays_connected: usize,
  /// Oldest queued event, so the UI can show queue age rather than a bare count.
  oldest_pending_at: Option<String>,
}

#[tauri::command]
fn get_nostr_outbox_status(
  state: State<AppState>,
  session_token: String,
) -> Result<NostrOutboxStatus, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  let relays_connected = state.relay_manager.lock().unwrap().relay_count();
  let (pending, oldest_pending_at) = state
    .db
    .nostr_outbox_summary(&handle)
    .map_err(|e| e.to_string())?;
  Ok(NostrOutboxStatus {
    pending,
    relays_connected,
    oldest_pending_at,
  })
}

/// Report which delivery regime the device is currently in, plus the mesh
/// capability surface. See `docs/implementation/DELIVERY_TIER_CONCEPT.md`.
///
/// `lanAvailable` means a local Iroh transport is *initialized*, not that a peer
/// answered — it describes this device's own transport, which is the honest
/// reading of "a local path exists". `meshPeerObserved` stays false. Loopback
/// and this computer's own LAN address are not another laptop.
/// `peer_is_another_machine` is the check a later observation has to pass.
#[tauri::command]
fn get_delivery_tier(state: State<AppState>) -> serde_json::Value {
  let relays_connected = state.relay_manager.lock().unwrap().relay_count();
  #[cfg(feature = "iroh")]
  let lan_available = state.iroh.lock().unwrap().is_some();
  #[cfg(not(feature = "iroh"))]
  let lan_available = false;

  let status = delivery_tier::TierStatus::from_inputs(delivery_tier::TierInputs {
    relays_connected,
    lan_available,
    mesh_transport_available: rns_t3::transport_compiled_in(),
    mesh_peer_observed: false,
  });

  serde_json::json!({
    "tier": status,
    "mesh": rns_t3::probe(),
  })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FlushOfflineResult {
  synced: i64,
  failed: i64,
  remaining: i64,
  /// Signed Nostr events delivered to a relay during this flush.
  nostr_synced: i64,
  /// Events that still failed; they keep the same id for the next attempt.
  nostr_failed: i64,
  /// Events still awaiting a relay, including any with no relay connected.
  nostr_pending: i64,
}

#[derive(serde::Deserialize)]
struct OfflineCreatePostPayload {
  content: String,
  #[serde(default = "default_town_tag")]
  town_tag: String,
  #[serde(default)]
  channel_id: String,
  #[serde(default)]
  media_hashes: Vec<String>,
}

fn default_town_tag() -> String {
  "tsu".to_string()
}

#[derive(serde::Deserialize)]
struct OfflineLikePostPayload {
  post_id: i64,
}

#[derive(serde::Deserialize)]
struct OfflineCreateReplyPayload {
  post_id: i64,
  content: String,
}

#[derive(serde::Deserialize)]
struct OfflineToggleFollowPayload {
  followed_handle: String,
}

#[tauri::command]
fn flush_offline_queue(state: State<AppState>, session_token: String) -> Result<FlushOfflineResult, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  let pending = state
    .db
    .get_pending_offline_actions(&handle)
    .map_err(|e| e.to_string())?;

  let mut synced = 0i64;
  let mut failed = 0i64;

  for (id, action_type, payload) in pending {
    let result: Result<(), String> = match action_type.as_str() {
      "create_post" => {
        let p: OfflineCreatePostPayload =
          serde_json::from_str(&payload).map_err(|e| format!("Invalid create_post payload: {}", e))?;
        validate_content(&p.content).map_err(map_err)?;
        validate_town(&p.town_tag).map_err(map_err)?;
        let hashes: Vec<String> = p.media_hashes.into_iter().take(10).collect();

        // Resume rather than re-create. If a previous attempt already inserted
        // the post, reuse that row; only insert when nothing was recorded.
        let existing_id = state
          .db
          .offline_action_result(id, &handle)
          .ok()
          .flatten()
          .and_then(|v| v.parse::<i64>().ok());
        let post = match existing_id {
          Some(post_id) => state
            .db
            .get_post(post_id, None)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| {
              // Recorded row is gone; fall through to a fresh create next flush.
              format!("Queued post {post_id} is missing; will recreate on next flush")
            })?,
          None => {
            let created = state
              .db
              .create_post(&handle, &p.content, &p.town_tag, &p.channel_id, &hashes)
              .map_err(|e| AppError::from(e).to_string())?;
            // Record before any further work so a crash here cannot duplicate.
            state
              .db
              .set_offline_action_result(id, &handle, &created.post.id.to_string())
              .map_err(|e| e.to_string())?;
            created.post
          }
        };

        if let Err(error) = queue_hosted_post(&state, &handle, &post) {
          log::warn!("Hosted post queued failed for {handle}: {error}");
        }
        publish_post_to_nostr(
          &state,
          &handle,
          post.id,
          &p.content,
          &p.town_tag,
          &p.channel_id,
          &hashes,
        );
        Ok(())
      }
      "like_post" => {
        let p: OfflineLikePostPayload =
          serde_json::from_str(&payload).map_err(|e| format!("Invalid like_post payload: {}", e))?;
        let _ = state
          .db
          .toggle_like(p.post_id, &handle)
          .map_err(|e| AppError::from(e).to_string())?;
        Ok(())
      }
      "create_reply" => {
        let p: OfflineCreateReplyPayload = serde_json::from_str(&payload)
          .map_err(|e| format!("Invalid create_reply payload: {}", e))?;
        validate_content(&p.content).map_err(map_err)?;
        let _ = state
          .db
          .create_reply(p.post_id, &handle, &p.content)
          .map_err(|e| AppError::from(e).to_string())?;
        publish_reply_to_nostr(&state, &handle, p.post_id, &p.content);
        Ok(())
      }
      "toggle_follow" => {
        let p: OfflineToggleFollowPayload = serde_json::from_str(&payload)
          .map_err(|e| format!("Invalid toggle_follow payload: {}", e))?;
        validate_handle(&p.followed_handle).map_err(map_err)?;
        let _ = state
          .db
          .toggle_follow(&handle, &p.followed_handle)
          .map_err(|e| e.to_string())?;
        let _ = publish_kind3_contact_list(&state, &handle);
        Ok(())
      }
      other => Err(format!("Unknown offline action type: {}", other)),
    };

    match result {
      Ok(()) => {
        state
          .db
          .mark_offline_action_synced_for_handle(id, &handle)
          .map_err(|e| e.to_string())?;
        synced += 1;
      }
      Err(e) => {
        log::warn!("Offline flush failed for {} (id={}): {}", action_type, id, e);
        failed += 1;
      }
    }
  }

  let _ = state.db.clear_synced_offline_actions(&handle);
  let remaining = state
    .db
    .count_pending_offline_actions(&handle)
    .map_err(|e| e.to_string())?;

  // Durable Nostr outbox drains after local actions so a post queued above gets
  // its first relay attempt in the same pass.
  let nostr = flush_nostr_outbox(&state, &handle);

  Ok(FlushOfflineResult {
    synced,
    failed,
    remaining,
    nostr_synced: nostr.synced,
    nostr_failed: nostr.failed,
    nostr_pending: nostr.pending,
  })
}

// ─── Cross-Device Sync ─────────────────────────────────

#[tauri::command]
fn get_user_account_data(state: State<AppState>, session_token: String) -> Result<serde_json::Value, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.get_user_account_data(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn log_device_sync(state: State<AppState>, device_id: String, sync_type: String, items_count: i64, duration_ms: i64, success: bool) -> Result<(), String> {
  state.db.log_device_sync(&device_id, &sync_type, items_count, duration_ms, success)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn run_tier0_benchmark(state: State<AppState>) -> Result<tier0_benchmark::Tier0BenchmarkReport, String> {
  Ok(tier0_benchmark::run_tier0_benchmarks(&state.db, &state.blob_store))
}

/// Mark first `/feed` interactive moment for cold-start telemetry (process clock).
/// Idempotent: first call wins; returns recorded ms from process start.
#[tauri::command]
fn mark_tier0_feed_interactive() -> Result<Option<u64>, String> {
  Ok(tier0_benchmark::mark_feed_interactive())
}

/// Snapshot current process elapsed ms (debug / Device B console).
#[tauri::command]
fn get_tier0_boot_timing() -> Result<serde_json::Value, String> {
  Ok(serde_json::json!({
    "processElapsedMs": tier0_benchmark::process_elapsed_ms(),
    "dbOpenMs": tier0_benchmark::db_open_ms(),
    "shellReadyMs": tier0_benchmark::shell_ready_ms(),
    "feedInteractiveMs": tier0_benchmark::feed_interactive_ms(),
    "shellReadyTargetMs": tier0_benchmark::SHELL_READY_TARGET_MS,
    "feedInteractiveTargetMs": tier0_benchmark::FEED_INTERACTIVE_TARGET_MS,
  }))
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NostrVisibilityTestResult {
  event_id: String,
  nevent: String,
  npub: String,
  content: String,
  relay_url: String,
  fetched_back: bool,
}

fn ensure_default_relays_connected(state: &AppState) -> Result<(), String> {
  if state.relay_manager.lock().unwrap().relay_count() > 0 {
    return Ok(());
  }
  let mut manager = state.relay_manager.lock().unwrap();
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  let connected = rt.block_on(async { manager.connect_to_default_relays().await })?;
  for url in &connected {
    let _ = state.db.upsert_relay_connection(url, "Public", "global", "connected");
  }
  if connected.is_empty() {
    return Err("No relays connected — check network and try Connect Defaults".to_string());
  }
  Ok(())
}

#[tauri::command]
fn publish_nostr_visibility_test(
  state: State<AppState>,
  session_token: String,
) -> Result<NostrVisibilityTestResult, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  let user_keys = load_user_nostr_keys(&state, &handle)?;
  ensure_default_relays_connected(&state)?;

  let content = format!(
    "#BlkSpace visibility test {} — if you see this on Damus or nostr.band, relay publish works.",
    uuid::Uuid::new_v4()
  );
  let tag_vecs = build_post_nostr_tags(&state, "tsu", "", &[]);
  use nostr_sdk::prelude::ToBech32;
  let npub = user_keys
    .public_key()
    .to_bech32()
    .map_err(|e| format!("npub encode: {}", e))?;

  let nostr_client = state.relay_manager.lock().unwrap().client_clone();
  let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
  let (event_id, nevent, fetched_back) = rt.block_on(async {
    use nostr_sdk::prelude::{Tag, EventBuilder};
    let nostr_tags: Vec<Tag> = tag_vecs
      .iter()
      .filter_map(|t| Tag::parse(t.clone()).ok())
      .collect();
    let event = EventBuilder::text_note(&content)
      .tags(nostr_tags)
      .sign(&user_keys)
      .await
      .map_err(|e| format!("Signing failed: {}", e))?;
    let event_id = event.id.to_hex();
    let nevent = event
      .id
      .to_bech32()
      .map_err(|e| format!("nevent encode: {}", e))?;
    nostr_client
      .send_event(event)
      .await
      .map_err(|e| format!("Publish failed: {}", e))?;
    let fetched_back = RelayManager::fetch_event_by_id_on_client(&nostr_client, &event_id, 20)
      .await?
      .map(|e| e.content == content)
      .unwrap_or(false);
    Ok::<_, String>((event_id, nevent, fetched_back))
  })?;

  Ok(NostrVisibilityTestResult {
    event_id,
    nevent,
    npub,
    content,
    relay_url: state
      .relay_manager
      .lock()
      .unwrap()
      .get_statuses()
      .first()
      .map(|status| status.url.clone())
      .unwrap_or_else(|| relay_manager::DEFAULT_RELAYS[0].to_string()),
    fetched_back,
  })
}

#[tauri::command]
fn get_device_sync_history(state: State<AppState>, device_id: String) -> Result<Vec<(String, i64, i64, bool)>, String> {
  state.db.get_device_sync_history(&device_id)
    .map_err(|e| e.to_string())
}

// ─── Relay Consensus Commands (Cache Poisoning Prevention) ─

#[tauri::command]
fn record_relay_consensus(
  state: State<AppState>,
  session_token: String,
  event_id: String,
  relay_url: String,
  content_hash: String,
) -> Result<bool, String> {
  let _ = get_handle_from_session(&state, &session_token)?;
  state.db.record_relay_consensus(&event_id, &relay_url, &content_hash)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_relay_consensus(
  state: State<AppState>,
  event_id: String,
) -> Result<Vec<(String, String)>, String> {
  state.db.get_relay_consensus(&event_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn validate_relay_consensus(
  state: State<AppState>,
  event_id: String,
  min_relays: usize,
) -> Result<bool, String> {
  state.db.validate_relay_consensus(&event_id, min_relays)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_relay_consensus_stats(
  state: State<AppState>,
  event_id: String,
) -> Result<(usize, usize, f64), String> {
  state.db.get_relay_consensus_stats(&event_id)
    .map_err(|e| e.to_string())
}

// ─── MIDF Graph Analysis Commands ────────────────────────

#[tauri::command]
fn get_follower_graph(
  state: State<AppState>,
  handle: String,
  depth: usize,
) -> Result<Vec<(String, String)>, String> {
  state.db.get_follower_graph(&handle, depth)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_star_pattern_score(
  state: State<AppState>,
  handle: String,
) -> Result<f64, String> {
  state.db.get_star_pattern_score(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_network_centrality(
  state: State<AppState>,
  handle: String,
) -> Result<f64, String> {
  state.db.get_network_centrality(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_follower_velocity(
  state: State<AppState>,
  handle: String,
) -> Result<f64, String> {
  state.db.get_follower_velocity(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_self_interaction_score(
  state: State<AppState>,
  handle: String,
) -> Result<f64, String> {
  state.db.get_self_interaction_score(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_content_similarity_score(
  state: State<AppState>,
  handle: String,
) -> Result<f64, String> {
  state.db.get_content_similarity_score(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_temporal_pattern_score(
  state: State<AppState>,
  handle: String,
) -> Result<f64, String> {
  state.db.get_temporal_pattern_score(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn calculate_malicious_intent_vector(
  state: State<AppState>,
  handle: String,
) -> Result<serde_json::Value, String> {
  state.db.calculate_malicious_intent_vector(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_malicious_intent_scores(
  state: State<AppState>,
  handle: String,
) -> Result<serde_json::Value, String> {
  match state.db.get_malicious_intent_scores(&handle).map_err(|e| e.to_string())? {
    Some(scores) => Ok(scores),
    None => Ok(serde_json::json!({"handle": handle, "overallScore": 0.0, "riskLevel": "unknown"})),
  }
}

#[tauri::command]
fn recalculate_all_malicious_intent_scores(
  state: State<AppState>,
  session_token: String,
) -> Result<usize, String> {
  let _ = get_handle_from_session(&state, &session_token)?;
  // Full-graph work is expensive — only allow authenticated sessions.
  // Future: gate on node admin role when role checks are hardened.
  state.db.recalculate_all_malicious_intent_scores()
    .map_err(|e| e.to_string())
}

// ─── Blob (Media) Commands ───────────────────────────────

/// Social uploads: images / video / audio / PDF / docs (Tier 0–friendly ceiling).
const MAX_UPLOAD_SIZE: usize = 50 * 1024 * 1024;

fn mime_from_filename(filename: &str) -> String {
  let ext = filename.rsplit('.').next().unwrap_or("").to_lowercase();
  match ext.as_str() {
    "jpg" | "jpeg" => "image/jpeg".into(),
    "png" => "image/png".into(),
    "gif" => "image/gif".into(),
    "webp" => "image/webp".into(),
    // SVG uploads rejected (scriptable XSS vector into privileged webview)
    // "svg" => "image/svg+xml".into(),
    "heic" | "heif" => "image/heic".into(),
    "avif" => "image/avif".into(),
    "bmp" => "image/bmp".into(),
    "mp4" | "m4v" => "video/mp4".into(),
    "webm" => "video/webm".into(),
    "mov" => "video/quicktime".into(),
    "avi" => "video/x-msvideo".into(),
    "mkv" => "video/x-matroska".into(),
    "mp3" => "audio/mpeg".into(),
    "m4a" | "aac" => "audio/mp4".into(),
    "aiff" | "aif" => "audio/aiff".into(),
    "ogg" | "opus" => "audio/ogg".into(),
    "wav" => "audio/wav".into(),
    "flac" => "audio/flac".into(),
    "pdf" => "application/pdf".into(),
    "doc" => "application/msword".into(),
    "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document".into(),
    "txt" | "md" => "text/plain".into(),
    "csv" => "text/csv".into(),
    "json" => "application/json".into(),
    "zip" => "application/zip".into(),
    "rtf" => "application/rtf".into(),
    _ => "application/octet-stream".into(),
  }
}

fn is_allowed_upload_ext(filename: &str) -> bool {
  let ext = filename.rsplit('.').next().unwrap_or("").to_lowercase();
  matches!(
    ext.as_str(),
    "jpg" | "jpeg" | "png" | "gif" | "webp" | "heic" | "heif" | "avif" | "bmp"
      | "mp4" | "m4v" | "webm" | "mov" | "avi" | "mkv"
      | "mp3" | "m4a" | "aac" | "ogg" | "opus" | "wav" | "flac" | "aiff" | "aif"
      | "pdf" | "doc" | "docx" | "txt" | "md" | "csv" | "json" | "zip" | "rtf"
  )
}

#[tauri::command]
fn upload_blob(
  state: State<AppState>,
  session_token: String,
  data: String,
  filename: String,
) -> Result<UploadBlobResult, String> {
  let uploader_handle = check_session_rate_limit(&state, &session_token)?;

  if filename.len() > 255 {
    return Err("Filename too long".to_string());
  }
  if !filename.contains('.') {
    return Err("Filename must have an extension".to_string());
  }
  if !is_allowed_upload_ext(&filename) {
    return Err(
      "Unsupported file type. Use images, video (mp4/webm/mov), audio (mp3/wav), PDF, or common docs."
        .to_string(),
    );
  }

  let bytes = base64::Engine::decode(
    &base64::engine::general_purpose::STANDARD,
    &data,
  ).map_err(|_| "Invalid base64 data".to_string())?;

  if bytes.is_empty() {
    return Err("Empty file".to_string());
  }
  if bytes.len() > MAX_UPLOAD_SIZE {
    return Err(format!(
      "File too large — maximum is {}MB",
      MAX_UPLOAD_SIZE / 1024 / 1024
    ));
  }

  let mime_type = mime_from_filename(&filename);
  let file_size = bytes.len() as i64;

  // Write to disk first (local blob store as fallback)
  let hash = state.blob_store.store_blob(&bytes)?;

  // For basic CID support: use the content hash as CID when Iroh not available.
  // When Iroh feature enabled and working, use real Iroh CID.
  #[cfg(feature = "iroh")]
  let cid = if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
    let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
    match rt.block_on(iroh.add_blob(&bytes)) {
      Ok(iroh_cid) => {
        log::info!("Stored blob in Iroh: {} (local hash: {})", iroh_cid, hash);
        Some(iroh_cid)
      }
      Err(e) => {
        log::warn!("Failed to store blob in Iroh: {}. Using content hash as CID.", e);
        Some(hash.clone())
      }
    }
  } else {
    Some(hash.clone())
  };
  #[cfg(not(feature = "iroh"))]
  let cid: Option<String> = Some(hash.clone());

  let (record, is_new) = state.db.insert_blob(&hash, cid.as_deref(), &filename, &mime_type, file_size, &uploader_handle)
    .map_err(|e| AppError::from(e).to_string())?;

  let mut earn = EarnResult::default();
  if is_new {
    let quality = state.db.update_engagement_quality(&uploader_handle)
      .map_err(|_| 0.0).unwrap_or(1.0);
    let reward = state.db.throttle_rewards(&uploader_handle, 10.0, quality);
    let throttled = state.db.rewards_throttled(&uploader_handle);
    let wb_actual = state
      .db
      .grant_weix_bucks(&uploader_handle, reward, "Media upload")
      .unwrap_or(0);
    if !throttled {
      state.db.grant_karma(&uploader_handle, "", 5, 0, "Content creation").ok();
    }
    earn = EarnResult::build(reward, wb_actual, 5, 0, throttled);
  }

  if let Err(e) = publish_blob_announce(
    &state,
    &uploader_handle,
    &hash,
    cid.as_deref(),
    &record.filename,
  ) {
    log::warn!("Auto blob announce after upload failed for {uploader_handle}: {e}");
  }

  Ok(UploadBlobResult {
    hash,
    cid,
    filename: record.filename,
    mime_type: record.mime_type,
    file_size: record.file_size,
    uploader_handle: record.uploader_handle,
    created_at: record.created_at,
    earn,
  })
}

#[tauri::command]
fn get_blob_bytes(state: State<AppState>, session_token: String, hash: String) -> Result<Option<String>, String> {
  // Profile songs / public media: guests may fetch content-addressed blobs.
  if !session_token.is_empty() {
    check_session_rate_limit(&state, &session_token)?;
  }
  // Accept either local content hash (sha256) or CID (iroh/blake3 when feature enabled).
  // Validation is lenient (both are 64 lowercase hex) so CIDs from posts/Nostr can be fetched directly.
  validate_blob_hash(&hash).ok(); // best-effort; continue even if odd format for future CID cases
  // If no record under hash col, we still proceed (may be pure cid key or will be served from Iroh).
  // Local blob_store fallback will only succeed for real sha hashes.

  // Try Iroh first (decentralized content fetching). Prefer the recorded CID (real Iroh/blake3 hash)
  // when present — this is the key step that makes "media CIDs" actually fetch from the Iroh store.
  #[cfg(feature = "iroh")]
  if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
    let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {}", e))?;
    // Look up record to get cid if available (upload stores cid separately from the local sha hash)
    let rec = state.db.get_blob_record(&hash).ok().flatten();
    let iroh_key = rec.as_ref().and_then(|r| r.cid.clone()).unwrap_or_else(|| hash.clone());
    match rt.block_on(iroh.get_blob(&iroh_key)) {
      Ok(Some(bytes)) => {
        let b64 = base64::Engine::encode(
          &base64::engine::general_purpose::STANDARD,
          &bytes,
        );
        return Ok(Some(b64));
      }
      Ok(None) => {
        log::warn!("Blob not found in Iroh under key {} (cid fallback from record)", iroh_key);
      }
      Err(e) => {
        log::warn!("Failed to fetch from Iroh under key {}: {}. Falling back to local storage.", iroh_key, e);
      }
    }
  }

  // Fallback to local blob store (only works for sha256 keys that were stored locally)
  if let Some(bytes) = state.blob_store.get_blob(&hash) {
    let b64 = base64::Engine::encode(
      &base64::engine::general_purpose::STANDARD,
      &bytes,
    );
    return Ok(Some(b64));
  }
  // Unknown key (e.g. a CID with no local sha record and no Iroh hit) -> treat as not available rather than hard error
  Ok(None)
}

#[tauri::command]
fn list_user_blobs(state: State<AppState>, session_token: String) -> Result<Vec<BlobRecord>, String> {
  let user_handle = check_session_rate_limit(&state, &session_token)?;
  state.db.list_user_blobs(&user_handle).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn delete_blob(
  state: State<AppState>,
  session_token: String,
  hash: String,
) -> Result<(), String> {
  let user_handle = check_session_rate_limit(&state, &session_token)?;
  validate_blob_hash(&hash)?;
  state.db.delete_blob_record(&hash, &user_handle)
    .map_err(|e| AppError::from(e).to_string())?;
  state.blob_store.delete_blob(&hash);
  Ok(())
}

#[tauri::command]
fn get_blob_metadata(state: State<AppState>, session_token: String, hash: String) -> Result<Option<BlobRecord>, String> {
  if !session_token.is_empty() {
    check_session_rate_limit(&state, &session_token)?;
  }
  validate_blob_hash(&hash)?;
  state.db.get_blob_record(&hash).map_err(|e| AppError::from(e).to_string())
}

/// Write MyYard CSS to a local file and open **LazyVim** (`nvim`) or the OS editor.
/// Classic `vim` is not used.
#[tauri::command]
fn open_myyard_css(handle: String, css: String, prefer_lazyvim: bool) -> Result<String, String> {
  let safe: String = handle
    .chars()
    .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
    .take(40)
    .collect();
  if safe.is_empty() {
    return Err("handle required".into());
  }
  let dir = std::env::temp_dir().join("blkspace-myyard");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let path = dir.join(format!("{safe}.css"));
  std::fs::write(&path, css).map_err(|e| e.to_string())?;
  let path_str = path.to_string_lossy().to_string();
  if prefer_lazyvim && spawn_lazyvim(&path) {
    return Ok(path_str);
  }
  #[cfg(target_os = "windows")]
  {
    std::process::Command::new("cmd")
      .args(["/C", "start", "", &path_str])
      .spawn()
      .map_err(|e| e.to_string())?;
  }
  #[cfg(target_os = "macos")]
  {
    std::process::Command::new("open")
      .args(["-t", &path_str])
      .spawn()
      .map_err(|e| e.to_string())?;
  }
  #[cfg(not(any(target_os = "windows", target_os = "macos")))]
  {
    std::process::Command::new("xdg-open")
      .arg(&path_str)
      .spawn()
      .map_err(|e| e.to_string())?;
  }
  Ok(path_str)
}

/// Run one Python or R cell with the homework toolchain from er1cbrown/lazyvim.
/// Python prefers the cell-morph course env, then ~/miniconda3. R uses Rscript. No shell. Stops after 8 seconds.
#[tauri::command]
fn run_homework_cell(lang: String, source: String) -> Result<String, String> {
  let lang = lang.trim().to_ascii_lowercase();
  if lang != "python" && lang != "r" {
    return Err("Only Python and R cells run in the app".into());
  }
  if source.len() > 8000 {
    return Err("That cell is too long".into());
  }
  if source.trim().is_empty() {
    return Err("The cell is empty".into());
  }
  let dir = std::env::temp_dir().join("blkspace-ide");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let ext = if lang == "r" { "R" } else { "py" };
  let path = dir.join(format!("cell-{}.{ext}", std::process::id()));
  std::fs::write(&path, &source).map_err(|e| e.to_string())?;
  let program = if lang == "r" {
    std::path::PathBuf::from(if cfg!(windows) { "Rscript.exe" } else { "Rscript" })
  } else {
    homework_python()
  };
  let result = run_file_bounded(&program, &path);
  let _ = std::fs::remove_file(&path);
  result
}

/// Write a notebook and open it in Neovim (LazyVim config).
/// A `.py` file is percent format. The same jupytext binary as Space pc
/// (`jupytext --to ipynb` from ~/miniconda3) writes the `.ipynb` beside it.
#[tauri::command]
fn open_notebook_in_lazyvim(title: String, filename: String, body: String) -> Result<String, String> {
  if body.len() > 200_000 {
    return Err("That notebook is too large".into());
  }
  let name = safe_notebook_filename(&filename, &title);
  let dir = std::env::temp_dir().join("blkspace-ide");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let written = dir.join(&name);
  std::fs::write(&written, body).map_err(|e| e.to_string())?;
  let path = if name.ends_with(".py") {
    jupytext_to_ipynb(&written).unwrap_or(written)
  } else {
    written
  };
  if spawn_lazyvim(&path) {
    return Ok(path.to_string_lossy().to_string());
  }
  Err("nvim was not found. Install Neovim and clone github.com/er1cbrown/lazyvim into the nvim config.".into())
}

/// Read scripture via the local bible-bridge tool (SWORD + Bible NLP + TSK + ML).
#[tauri::command]
fn read_scripture(
  query: String,
  versions: Option<String>,
  engine: Option<String>,
  xref: Option<bool>,
  predict: Option<bool>,
) -> Result<String, String> {
  let script = std::env::var("BLKSPACE_BIBLE_BRIDGE")
    .map(std::path::PathBuf::from)
    .unwrap_or_else(|_| {
      let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_default();
      std::path::PathBuf::from(home).join("Desktop/bible-bridge/bible_bridge.py")
    });
  if !script.exists() {
    return Err(format!("bible_bridge.py not found at {}", script.display()));
  }
  let mut args: Vec<String> = vec![script.to_string_lossy().to_string(), query, "--json".into()];
  if let Some(v) = versions {
    args.push("--versions".into());
    args.push(v);
  }
  if let Some(e) = engine {
    args.push("--engine".into());
    args.push(e);
  }
  if xref == Some(false) {
    args.push("--no-xref".into());
  }
  if predict == Some(true) {
    args.push("--predict".into());
  }
  run_args_bounded(&homework_python(), &args)
}

fn run_args_bounded(program: &std::path::Path, args: &[String]) -> Result<String, String> {
  use std::io::Read;
  use std::process::{Command, Stdio};
  use std::time::{Duration, Instant};
  let mut child = Command::new(program)
    .args(args)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| format!("Could not start {}: {e}", program.display()))?;
  let mut stdout = child.stdout.take();
  let mut stderr = child.stderr.take();
  let out_thread = std::thread::spawn(move || {
    let mut text = String::new();
    if let Some(pipe) = stdout.as_mut() {
      let _ = pipe.read_to_string(&mut text);
    }
    text
  });
  let err_thread = std::thread::spawn(move || {
    let mut text = String::new();
    if let Some(pipe) = stderr.as_mut() {
      let _ = pipe.read_to_string(&mut text);
    }
    text
  });
  let deadline = Instant::now() + Duration::from_secs(8);
  loop {
    match child.try_wait() {
      Ok(Some(status)) => {
        let mut text = out_thread.join().unwrap_or_default();
        let err = err_thread.join().unwrap_or_default();
        if !err.is_empty() {
          if !text.is_empty() {
            text.push('\n');
          }
          text.push_str(&err);
        }
        if text.len() > 20_000 {
          text.truncate(20_000);
          text.push_str("\n…");
        }
        if status.success() {
          return Ok(text);
        }
        return Err(if text.is_empty() {
          format!("exit {}", status.code().unwrap_or(1))
        } else {
          text
        });
      }
      Ok(None) if Instant::now() >= deadline => {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Stopped after 8 seconds".into());
      }
      Ok(None) => std::thread::sleep(Duration::from_millis(40)),
      Err(e) => return Err(e.to_string()),
    }
  }
}

/// Same converter as lua/config/keymaps.lua Space pc.
fn homework_jupytext() -> Option<std::path::PathBuf> {
  for key in ["USERPROFILE", "HOME"] {
    if let Ok(home) = std::env::var(key) {
      for rel in ["miniconda3/Scripts/jupytext.exe", "miniconda3/bin/jupytext"] {
        let path = std::path::PathBuf::from(&home).join(rel);
        if path.exists() {
          return Some(path);
        }
      }
    }
  }
  None
}

fn jupytext_to_ipynb(py_path: &std::path::Path) -> Result<std::path::PathBuf, String> {
  let bin = homework_jupytext().ok_or_else(|| {
    "jupytext was not found under miniconda3. In LazyVim, Space pc runs that convert.".to_string()
  })?;
  let output = std::process::Command::new(&bin)
    .arg("--to")
    .arg("ipynb")
    .arg(py_path)
    .output()
    .map_err(|e| format!("Could not start jupytext: {e}"))?;
  if !output.status.success() {
    let err = String::from_utf8_lossy(&output.stderr);
    let out = String::from_utf8_lossy(&output.stdout);
    let text = if err.trim().is_empty() { out } else { err };
    return Err(if text.trim().is_empty() {
      format!("jupytext exited {}", output.status.code().unwrap_or(1))
    } else {
      text.to_string()
    });
  }
  let ipynb = py_path.with_extension("ipynb");
  if !ipynb.exists() {
    return Err("jupytext did not write the .ipynb beside the .py".into());
  }
  Ok(ipynb)
}

fn safe_notebook_filename(filename: &str, title: &str) -> String {
  let raw = filename.trim();
  let (stem_raw, ext) = if let Some(stem) = raw.strip_suffix(".tex") {
    (stem, "tex")
  } else if let Some(stem) = raw.strip_suffix(".qmd") {
    (stem, "qmd")
  } else if let Some(stem) = raw.strip_suffix(".py") {
    (stem, "py")
  } else {
    ("", "qmd")
  };
  let mut stem: String = stem_raw
    .chars()
    .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
    .take(40)
    .collect();
  if stem.is_empty() {
    stem = title
      .chars()
      .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
      .take(40)
      .collect();
  }
  if stem.is_empty() {
    stem = "homework".to_string();
  }
  format!("{stem}.{ext}")
}

fn homework_python() -> std::path::PathBuf {
  for key in ["HOME", "USERPROFILE"] {
    if let Ok(home) = std::env::var(key) {
      for rel in [
        "miniconda3/envs/cell-morph/python.exe",
        "miniconda3/envs/cell-morph/bin/python",
        "miniconda3/python.exe",
        "miniconda3/bin/python",
      ] {
        let path = std::path::PathBuf::from(&home).join(rel);
        if path.exists() {
          return path;
        }
      }
    }
  }
  std::path::PathBuf::from(if cfg!(windows) { "python.exe" } else { "python3" })
}

fn run_file_bounded(program: &std::path::Path, script: &std::path::Path) -> Result<String, String> {
  use std::io::Read;
  use std::process::{Command, Stdio};
  use std::time::{Duration, Instant};

  let mut child = Command::new(program)
    .arg(script)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| format!("Could not start {}: {e}", program.display()))?;
  let mut stdout = child.stdout.take();
  let mut stderr = child.stderr.take();
  let out_thread = std::thread::spawn(move || {
    let mut text = String::new();
    if let Some(pipe) = stdout.as_mut() {
      let _ = pipe.read_to_string(&mut text);
    }
    text
  });
  let err_thread = std::thread::spawn(move || {
    let mut text = String::new();
    if let Some(pipe) = stderr.as_mut() {
      let _ = pipe.read_to_string(&mut text);
    }
    text
  });
  let deadline = Instant::now() + Duration::from_secs(8);
  loop {
    match child.try_wait() {
      Ok(Some(status)) => {
        let mut text = out_thread.join().unwrap_or_default();
        let err = err_thread.join().unwrap_or_default();
        if !err.is_empty() {
          if !text.is_empty() {
            text.push('\n');
          }
          text.push_str(&err);
        }
        if text.len() > 20_000 {
          text.truncate(20_000);
          text.push_str("\n…");
        }
        if status.success() {
          return Ok(text);
        }
        return Err(if text.is_empty() {
          format!("exit {}", status.code().unwrap_or(1))
        } else {
          text
        });
      }
      Ok(None) if Instant::now() >= deadline => {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Stopped after 8 seconds".into());
      }
      Ok(None) => std::thread::sleep(Duration::from_millis(40)),
      Err(e) => return Err(e.to_string()),
    }
  }
}

/// Config root Neovim uses for `stdpath("config")`.
fn nvim_config_root() -> std::path::PathBuf {
  #[cfg(windows)]
  {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
      if !local.is_empty() {
        return std::path::PathBuf::from(local);
      }
    }
  }
  if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
    if !xdg.is_empty() {
      return std::path::PathBuf::from(xdg);
    }
  }
  let home = std::env::var("HOME")
    .or_else(|_| std::env::var("USERPROFILE"))
    .unwrap_or_default();
  if home.is_empty() {
    return std::path::PathBuf::from(".config");
  }
  std::path::PathBuf::from(home).join(".config")
}

/// `None` means the default config (`…/nvim`), where options.lua already sets
/// the homework env. `Some("lazyvim")` is only when that named folder is the
/// one that has init.lua. A missing named folder must not win: nvim still
/// starts, and the real env would never load.
fn lazyvim_appname(config_root: &std::path::Path) -> Option<&'static str> {
  let nvim_init = config_root.join("nvim").join("init.lua");
  let named_init = config_root.join("lazyvim").join("init.lua");
  if nvim_init.is_file() {
    return None;
  }
  if named_init.is_file() {
    return Some("lazyvim");
  }
  None
}

/// LazyVim is Neovim plus the config already installed under the nvim config dir.
fn spawn_lazyvim(path: &std::path::Path) -> bool {
  let appname = lazyvim_appname(&nvim_config_root());
  let mut cmd = std::process::Command::new("nvim");
  if let Some(name) = appname {
    cmd.env("NVIM_APPNAME", name);
  }
  cmd.arg(path).spawn().is_ok()
}

#[cfg(test)]
mod lazyvim_env_tests {
  use super::lazyvim_appname;

  fn with_init(root: &std::path::Path, folder: &str) {
    let dir = root.join(folder);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("init.lua"), "-- test\n").unwrap();
  }

  #[test]
  fn default_nvim_config_keeps_the_installed_env() {
    let root = std::env::temp_dir().join(format!("blkspace-nvim-env-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    with_init(&root, "nvim");
    assert_eq!(lazyvim_appname(&root), None);
    let _ = std::fs::remove_dir_all(&root);
  }

  #[test]
  fn named_lazyvim_folder_is_used_only_when_it_is_the_install() {
    let root = std::env::temp_dir().join(format!("blkspace-nvim-named-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    with_init(&root, "lazyvim");
    assert_eq!(lazyvim_appname(&root), Some("lazyvim"));
    with_init(&root, "nvim");
    assert_eq!(lazyvim_appname(&root), None);
    let _ = std::fs::remove_dir_all(&root);
  }
}

// ─── Sendme-inspired share tickets (content-addressed drop) ───

fn blob_bytes_available(state: &AppState, hash: &str, cid: Option<&str>) -> bool {
  if state.blob_store.blob_exists(hash) {
    return true;
  }
  #[cfg(feature = "iroh")]
  if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
    if let Ok(rt) = tokio::runtime::Runtime::new() {
      let key = cid.unwrap_or(hash);
      if rt.block_on(iroh.has_blob(key)).unwrap_or(false) {
        return true;
      }
      if let Some(c) = cid {
        if c != hash && rt.block_on(iroh.has_blob(c)).unwrap_or(false) {
          return true;
        }
      }
    }
  }
  let _ = cid;
  false
}

#[tauri::command]
fn create_blob_share_ticket(
  state: State<AppState>,
  session_token: String,
  hash: String,
  note: Option<String>,
) -> Result<sendme_share::BlobShareTicket, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  validate_blob_hash(&hash)?;
  let rec = state
    .db
    .get_blob_record(&hash)
    .map_err(|e| AppError::from(e).to_string())?
    .ok_or_else(|| "Blob not found — upload first, then share".to_string())?;
  if rec.uploader_handle != handle {
    return Err("Only the uploader can create a share ticket".to_string());
  }
  let note = note.and_then(|text| {
    let trimmed = text.trim();
    if trimmed.is_empty() {
      None
    } else {
      Some(trimmed.to_string())
    }
  });
  if note.as_ref().is_some_and(|text| text.chars().count() > 2000) {
    return Err("Message is too long (max 2000 characters)".to_string());
  }

  let payload = sendme_share::BlobSharePayload {
    v: 2,
    hash: rec.hash.clone(),
    cid: rec.cid.clone(),
    name: rec.filename.clone(),
    mime: rec.mime_type.clone(),
    size: rec.file_size,
    src: "blkspace".to_string(),
    issued_at: 0,
    expires_at: 0,
    issuer: None,
    signature: None,
    p2p_ticket: None,
    note,
  };
  let keys = load_user_nostr_keys(&state, &handle)?;
  #[cfg(feature = "iroh-net")]
  let p2p_ticket = if let Some(cid) = rec.cid.as_deref() {
    let iroh = state.iroh.lock().unwrap();
    if let Some(node) = iroh.as_ref() {
      let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {e}"))?;
      Some(rt.block_on(node.ticket_for_hash(cid))?)
    } else {
      None
    }
  } else {
    None
  };
  #[cfg(not(feature = "iroh-net"))]
  let p2p_ticket: Option<String> = None;
  let mut payload = payload;
  payload.p2p_ticket = p2p_ticket;
  let payload = sendme_share::sign_payload(payload, &keys, 24 * 60 * 60)?;
  let ticket = payload.encode_ticket()?;
  let available = blob_bytes_available(&state, &rec.hash, rec.cid.as_deref());
  let p2p_hint = if available {
    "Bytes are on this device. Peer can receive via ticket if they already sync this content, or use sendme CLI for live P2P.".to_string()
  } else {
    "Metadata only — re-upload or keep the app online so peers with the same content hash can materialize.".to_string()
  };

  Ok(sendme_share::BlobShareTicket {
    ticket,
    payload,
    bytes_available: available,
    p2p_hint,
  })
}

#[tauri::command]
fn receive_blob_share_ticket(
  state: State<AppState>,
  session_token: String,
  ticket: String,
) -> Result<sendme_share::ReceiveShareResult, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  let raw = ticket.trim();
  if sendme_share::looks_like_external_blob_ticket(raw) {
    #[cfg(feature = "iroh-net")]
    {
      if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
        let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {e}"))?;
        match rt.block_on(iroh.download_ticket(raw)) {
          Ok(bytes) => {
            let local_hash = state.blob_store.store_blob(&bytes)?;
            let (record, _) = state
              .db
              .insert_blob(
                &local_hash,
                None,
                "iroh-drop.bin",
                "application/octet-stream",
                bytes.len() as i64,
                &handle,
              )
              .map_err(|e| AppError::from(e).to_string())?;
            return Ok(sendme_share::ReceiveShareResult {
              hash: record.hash,
              cid: record.cid,
              filename: record.filename,
              mime_type: record.mime_type,
              file_size: record.file_size,
              source: "iroh-p2p".to_string(),
              message: "Materialized from sendme/iroh BlobTicket (in-app hole-punch)".to_string(),
              note: None,
            });
          }
          Err(e) => {
            log::warn!("in-app BlobTicket download failed: {e}");
          }
        }
      }
    }
    let info = sendme_share::detect_sendme_cli();
    let cmd = sendme_share::sendme_receive_command(raw);
    return Err(format!(
      "External sendme/iroh ticket. In-app P2P missed; run on this machine:\n  {}\n{}",
      cmd,
      if info.installed {
        format!("(sendme found{})", info.version.map(|v| format!(": {v}")).unwrap_or_default())
      } else {
        format!("Install with: {}", info.install_hint)
      }
    ));
  }

  let payload = sendme_share::BlobSharePayload::decode_ticket(raw)?;
  sendme_share::verify_payload(&payload)?;
  let hash = if !payload.hash.is_empty() {
    payload.hash.clone()
  } else {
    payload
      .cid
      .clone()
      .ok_or_else(|| "Ticket has no hash or cid".to_string())?
  };

  // Already local?
  if let Some(bytes) = state.blob_store.get_blob(&hash) {
    if sendme_share::sha256_hex(&bytes) != payload.hash || bytes.len() as i64 != payload.size {
      return Err("Local content does not match the share ticket".to_string());
    }
    let cid = payload.cid.as_deref();
    let (record, _) = state
      .db
      .insert_blob(
        &hash,
        cid,
        &payload.name,
        &payload.mime,
        bytes.len() as i64,
        &handle,
      )
      .map_err(|e| AppError::from(e).to_string())?;
    return Ok(sendme_share::ReceiveShareResult {
      hash: record.hash,
      cid: record.cid,
      filename: record.filename,
      mime_type: record.mime_type,
      file_size: record.file_size,
      source: "local".to_string(),
      message: "Materialized from local blob store".to_string(),
      note: payload.note.clone(),
    });
  }

  // Iroh store (Full build)
  #[cfg(feature = "iroh-net")]
  if let Some(p2p_ticket) = payload.p2p_ticket.as_deref() {
    if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
      let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {e}"))?;
      match rt.block_on(iroh.download_ticket(p2p_ticket)) {
        Ok(bytes) => {
          if sendme_share::sha256_hex(&bytes) != payload.hash || bytes.len() as i64 != payload.size {
            return Err("P2P content does not match the share ticket".to_string());
          }
          let local_hash = state.blob_store.store_blob(&bytes)?;
          let (record, _) = state
            .db
            .insert_blob(
              &local_hash,
              payload.cid.as_deref(),
              &payload.name,
              &payload.mime,
              bytes.len() as i64,
              &handle,
            )
            .map_err(|e| AppError::from(e).to_string())?;
          return Ok(sendme_share::ReceiveShareResult {
            hash: record.hash,
            cid: record.cid,
            filename: record.filename,
            mime_type: record.mime_type,
            file_size: record.file_size,
            source: "iroh-p2p".to_string(),
            message: "Materialized from in-app Iroh P2P".to_string(),
            note: payload.note.clone(),
          });
        }
        Err(e) => log::warn!("in-app Iroh P2P download failed: {e}"),
      }
    }
  }

  #[cfg(feature = "iroh")]
  if let Some(iroh) = state.iroh.lock().unwrap().as_ref() {
    let rt = tokio::runtime::Runtime::new().map_err(|e| format!("Runtime error: {e}"))?;
    let keys: Vec<String> = [
      payload.cid.clone(),
      Some(hash.clone()),
      Some(payload.hash.clone()),
    ]
    .into_iter()
    .flatten()
    .filter(|k| !k.is_empty())
    .collect::<std::collections::HashSet<_>>()
    .into_iter()
    .collect();

    for key in keys {
      match rt.block_on(iroh.get_blob(&key)) {
        Ok(Some(bytes)) => {
          if sendme_share::sha256_hex(&bytes) != payload.hash || bytes.len() as i64 != payload.size {
            log::warn!("Ignoring Iroh bytes that do not match share ticket");
            continue;
          }
          let local_hash = state.blob_store.store_blob(&bytes)?;
          let cid = payload.cid.clone().or(Some(key));
          let (record, _) = state
            .db
            .insert_blob(
              &local_hash,
              cid.as_deref(),
              &payload.name,
              &payload.mime,
              bytes.len() as i64,
              &handle,
            )
            .map_err(|e| AppError::from(e).to_string())?;
          return Ok(sendme_share::ReceiveShareResult {
            hash: record.hash,
            cid: record.cid,
            filename: record.filename,
            mime_type: record.mime_type,
            file_size: record.file_size,
            source: "iroh".to_string(),
            message: "Materialized from Iroh content store".to_string(),
            note: payload.note.clone(),
          });
        }
        Ok(None) => {}
        Err(e) => log::warn!("receive ticket iroh get {}: {}", key, e),
      }
    }
  }

  let cli = sendme_share::detect_sendme_cli();
  Err(format!(
    "Content not on this device yet (hash {}). \
     Keep sender online with the same mesh/Iroh store, re-sync account content, \
     or use sendme CLI for live P2P: `{}`. {}",
    if hash.len() > 12 { &hash[..12] } else { &hash },
    cli.receive_example,
    if cli.installed {
      "sendme is installed on PATH."
    } else {
      "Install: prebuilt sendme 0.36.0 on PATH (~/.local/bin/sendme). Do not cargo install."
    }
  ))
}

// ─── Reticulum optional mesh lane — bundled native rns/rnsd (no Python sidecar) ───

#[tauri::command]
fn reticulum_status(state: State<AppState>) -> reticulum_bridge::ReticulumStatus {
  reticulum_bridge::reticulum_status(&state.app_dir)
}

#[tauri::command]
fn reticulum_announce_yard(
  state: State<AppState>,
  yard: String,
  handle: String,
) -> Result<serde_json::Value, String> {
  reticulum_bridge::reticulum_announce_yard(&state.app_dir, &yard, &handle)
}

#[tauri::command]
fn reticulum_send_yard_note(
  state: State<AppState>,
  yard: String,
  handle: String,
  text: String,
) -> Result<serde_json::Value, String> {
  reticulum_bridge::reticulum_send_yard_note(&state.app_dir, &yard, &handle, &text)
}

#[tauri::command]
fn get_sendme_cli_info() -> sendme_share::SendmeCliInfo {
  sendme_share::detect_sendme_cli()
}

#[tauri::command]
fn get_sendme_cli_commands(path: Option<String>, ticket: Option<String>) -> serde_json::Value {
  serde_json::json!({
    "send": path.map(|p| sendme_share::sendme_send_command(&p)),
    "receive": ticket.map(|t| sendme_share::sendme_receive_command(&t)),
    "install": "Put prebuilt sendme 0.36.0 on PATH (~/.local/bin/sendme). Do not cargo install.",
    "docs": "https://github.com/n0-computer/sendme",
  })
}

// ─── Karma, yards, profile extensions ───────────────────

#[tauri::command]
fn join_yard(state: State<AppState>, session_token: String, community_id: String) -> Result<JoinYardResult, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state.db.join_yard(&handle, &community_id).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn leave_yard(state: State<AppState>, session_token: String, community_id: String) -> Result<(), String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state.db.leave_yard(&handle, &community_id).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn is_yard_member(state: State<AppState>, session_token: String, community_id: String) -> Result<bool, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.is_yard_member(&handle, &community_id).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_yard_members(state: State<AppState>, community_id: String) -> Result<Vec<String>, String> {
  state.db.list_yard_members(&community_id).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_community_roles(
  state: State<AppState>,
  community_id: String,
) -> Result<Vec<CommunityRoleEntry>, String> {
  state
    .db
    .list_community_roles(&community_id)
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_yard_events(
  state: State<AppState>,
  community_id: String,
  current_user: Option<String>,
) -> Result<Vec<YardEvent>, String> {
  state
    .db
    .list_yard_events(&community_id, current_user.as_deref())
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn create_yard_event(
  state: State<AppState>,
  session_token: String,
  community_id: String,
  title: String,
  description: String,
  location: String,
  starts_at: String,
  ends_at: Option<String>,
  capacity: Option<i64>,
  org_id: Option<String>,
  requires_org_member: Option<bool>,
  ticket_price_wb: Option<i64>,
  event_kind: Option<String>,
) -> Result<YardEvent, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  authorize_create_yard_event(&state.db, &handle, &community_id)?;
  state
    .db
    .create_yard_event(
      &community_id,
      &handle,
      &title,
      &description,
      &location,
      &starts_at,
      ends_at.as_deref(),
      capacity,
      org_id.as_deref(),
      requires_org_member.unwrap_or(false),
      ticket_price_wb.unwrap_or(0),
      event_kind.as_deref(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn rsvp_yard_event(
  state: State<AppState>,
  session_token: String,
  event_id: i64,
  status: String,
) -> Result<RsvpYardEventResult, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .rsvp_yard_event(&handle, event_id, &status)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn cancel_yard_event_rsvp(
  state: State<AppState>,
  session_token: String,
  event_id: i64,
) -> Result<bool, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .cancel_yard_event_rsvp(&handle, event_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_event_guests(
  state: State<AppState>,
  session_token: String,
  event_id: i64,
) -> Result<Vec<events_ticketing::EventGuest>, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .list_event_guests(&handle, event_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn check_in_event_guest(
  state: State<AppState>,
  session_token: String,
  event_id: i64,
  ticket_or_handle: String,
) -> Result<serde_json::Value, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .check_in_event_guest(&handle, event_id, &ticket_or_handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_open_to_opportunities(
  state: State<AppState>,
  session_token: Option<String>,
  filter: Option<String>,
) -> Result<Vec<serde_json::Value>, String> {
  if let Some(tok) = session_token {
    if !tok.is_empty() {
      let _ = check_session_rate_limit(&state, &tok)?;
    }
  }
  state
    .db
    .list_open_to_opportunities(filter.as_deref())
    .map_err(|e| e.to_string())
}

// ─── Club activities ─────────────────────────────────────

#[tauri::command]
fn list_club_templates() -> Vec<club_activities::ClubTemplate> {
  club_activities::templates()
}

#[tauri::command]
fn apply_club_template(
  state: State<AppState>,
  session_token: String,
  community_id: String,
  template_id: String,
) -> Result<serde_json::Value, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .apply_club_template(&community_id, &template_id, &handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_applied_club_templates(
  state: State<AppState>,
  community_id: String,
) -> Result<Vec<String>, String> {
  state
    .db
    .list_applied_club_templates(&community_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_reading_circles(
  state: State<AppState>,
  community_id: String,
) -> Result<Vec<club_activities::ReadingCircle>, String> {
  state
    .db
    .list_reading_circles(&community_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_reading_circle(
  state: State<AppState>,
  session_token: String,
  community_id: String,
  title: String,
  media_type: String,
  description: String,
  current_work: String,
  org_id: Option<String>,
) -> Result<club_activities::ReadingCircle, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .create_reading_circle(
      &community_id,
      &handle,
      &title,
      &media_type,
      &description,
      &current_work,
      org_id.as_deref(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn join_reading_circle(
  state: State<AppState>,
  session_token: String,
  circle_id: i64,
) -> Result<(), String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .join_reading_circle(circle_id, &handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_reading_current(
  state: State<AppState>,
  session_token: String,
  circle_id: i64,
  work: String,
  chapter: String,
) -> Result<(), String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  // Only the circle creator may change the current work/chapter
  let created_by = state
    .db
    .get_reading_circle_creator(circle_id)
    .map_err(|e| e.to_string())?;
  if created_by != handle {
    return Err("Only the reading circle creator can set the current work".to_string());
  }
  state
    .db
    .set_reading_current(circle_id, &work, &chapter)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn add_reading_entry(
  state: State<AppState>,
  session_token: String,
  circle_id: i64,
  entry_type: String,
  title: String,
  body: String,
  media_ref: String,
  chapter_label: String,
) -> Result<club_activities::ReadingEntry, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .add_reading_entry(
      circle_id,
      &handle,
      &entry_type,
      &title,
      &body,
      &media_ref,
      &chapter_label,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_reading_entries(
  state: State<AppState>,
  circle_id: i64,
) -> Result<Vec<club_activities::ReadingEntry>, String> {
  state
    .db
    .list_reading_entries(circle_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_tournaments(
  state: State<AppState>,
  community_id: String,
) -> Result<Vec<club_activities::Tournament>, String> {
  state
    .db
    .list_tournaments(&community_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_tournament(
  state: State<AppState>,
  session_token: String,
  community_id: String,
  title: String,
  game_title: String,
  description: String,
  max_players: i64,
  prize_text: String,
  prize_wb: i64,
  event_id: Option<i64>,
) -> Result<club_activities::Tournament, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .create_tournament(
      &community_id,
      &handle,
      &title,
      &game_title,
      &description,
      max_players,
      &prize_text,
      prize_wb,
      event_id,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn register_tournament(
  state: State<AppState>,
  session_token: String,
  tournament_id: i64,
) -> Result<serde_json::Value, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .register_tournament(tournament_id, &handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_tournament_entrants(
  state: State<AppState>,
  tournament_id: i64,
) -> Result<Vec<serde_json::Value>, String> {
  state
    .db
    .list_tournament_entrants(tournament_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn generate_tournament_bracket(
  state: State<AppState>,
  session_token: String,
  tournament_id: i64,
) -> Result<Vec<club_activities::TournamentMatch>, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .generate_tournament_bracket(tournament_id, &handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_tournament_matches(
  state: State<AppState>,
  tournament_id: i64,
) -> Result<Vec<club_activities::TournamentMatch>, String> {
  state
    .db
    .list_tournament_matches(tournament_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn report_tournament_match(
  state: State<AppState>,
  session_token: String,
  match_id: i64,
  score_a: i64,
  score_b: i64,
) -> Result<club_activities::TournamentMatch, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .report_tournament_match(match_id, &handle, score_a, score_b)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn broadcast_opportunity_to_yard(
  state: State<AppState>,
  session_token: String,
  opportunity_id: i64,
) -> Result<CreatePostResult, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .broadcast_opportunity_to_yard(opportunity_id, &handle)
    .map_err(|e| e.to_string())
}

// ─── Studio (photo/video portfolio + client delivery) ────

#[tauri::command]
fn studio_list_collections(
  state: State<AppState>,
  owner_handle: String,
  viewer_handle: Option<String>,
) -> Result<Vec<studio::StudioCollection>, String> {
  state
    .db
    .studio_list_collections(&owner_handle, viewer_handle.as_deref())
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_create_collection(
  state: State<AppState>,
  session_token: String,
  title: String,
  description: String,
  cover_ref: String,
  visibility: String,
) -> Result<studio::StudioCollection, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_create_collection(&handle, &title, &description, &cover_ref, &visibility)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_add_collection_item(
  state: State<AppState>,
  session_token: String,
  collection_id: i64,
  media_ref: String,
  caption: String,
  kind: String,
) -> Result<studio::StudioCollectionItem, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_add_collection_item(&handle, collection_id, &media_ref, &caption, &kind)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_list_collection_items(
  state: State<AppState>,
  collection_id: i64,
) -> Result<Vec<studio::StudioCollectionItem>, String> {
  state
    .db
    .studio_list_collection_items(collection_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_list_my_shoots(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<studio::StudioShoot>, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_list_my_shoots(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_list_client_deliveries(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<studio::StudioShoot>, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_list_client_deliveries(&handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_create_shoot(
  state: State<AppState>,
  session_token: String,
  title: String,
  description: String,
  client_handle: String,
  client_label: String,
  access_mode: String,
  price_wb: i64,
  pin_code: String,
) -> Result<studio::StudioShoot, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_create_shoot(
      &handle,
      &title,
      &description,
      &client_handle,
      &client_label,
      &access_mode,
      price_wb,
      &pin_code,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_add_shoot_asset(
  state: State<AppState>,
  session_token: String,
  shoot_id: i64,
  media_ref: String,
  filename: String,
  caption: String,
  kind: String,
) -> Result<studio::StudioAsset, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_add_asset(&handle, shoot_id, &media_ref, &filename, &caption, &kind)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_list_shoot_assets(
  state: State<AppState>,
  session_token: Option<String>,
  shoot_id: i64,
  viewer_handle: Option<String>,
) -> Result<Vec<studio::StudioAsset>, String> {
  let viewer = if let Some(tok) = session_token {
    if !tok.is_empty() {
      check_session_rate_limit(&state, &tok)?
    } else {
      viewer_handle.unwrap_or_else(|| "guest".into())
    }
  } else {
    viewer_handle.unwrap_or_else(|| "guest".into())
  };
  state
    .db
    .studio_list_assets(shoot_id, &viewer)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_publish_shoot(
  state: State<AppState>,
  session_token: String,
  shoot_id: i64,
) -> Result<studio::StudioShoot, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_publish_shoot(&handle, shoot_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_grant_access(
  state: State<AppState>,
  session_token: String,
  shoot_id: i64,
  client_handle: String,
) -> Result<serde_json::Value, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_grant_access(&handle, shoot_id, &client_handle)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_purchase_access(
  state: State<AppState>,
  session_token: String,
  shoot_id: i64,
) -> Result<serde_json::Value, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_purchase_access(&handle, shoot_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_export_manifest(
  state: State<AppState>,
  session_token: String,
  shoot_id: i64,
) -> Result<serde_json::Value, String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state
    .db
    .studio_export_manifest(&handle, shoot_id)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn studio_get_shoot(
  state: State<AppState>,
  shoot_id: i64,
  viewer_handle: Option<String>,
  session_token: Option<String>,
) -> Result<Option<studio::StudioShoot>, String> {
  let viewer = if let Some(tok) = session_token {
    if !tok.is_empty() {
      check_session_rate_limit(&state, &tok).unwrap_or_else(|_| {
        viewer_handle.clone().unwrap_or_else(|| "guest".into())
      })
    } else {
      viewer_handle.unwrap_or_else(|| "guest".into())
    }
  } else {
    viewer_handle.unwrap_or_else(|| "guest".into())
  };
  state
    .db
    .studio_get_shoot(shoot_id, &viewer)
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_wall_post(
  state: State<AppState>,
  session_token: String,
  wall_owner: String,
  content: String,
) -> Result<WallPostResult, String> {
  let author = check_session_rate_limit(&state, &session_token)?;
  validate_content(&content).map_err(map_err)?;
  let auto = wall_owner == author;
  state.db.create_wall_post(&wall_owner, &author, &content, auto)
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn list_wall_posts(state: State<AppState>, session_token: String, wall_owner: String) -> Result<Vec<WallPost>, String> {
  let viewer = get_handle_from_session(&state, &session_token)?;
  state.db.list_wall_posts(&wall_owner, &viewer).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn approve_wall_post(state: State<AppState>, session_token: String, post_id: i64) -> Result<ApproveWallPostResult, String> {
  let owner = check_session_rate_limit(&state, &session_token)?;
  state.db.approve_wall_post(&owner, post_id).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn update_pro_profile(state: State<AppState>, session_token: String, json: String) -> Result<(), String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state.db.update_pro_profile(&handle, &json).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn update_profile_layout(state: State<AppState>, session_token: String, json: String) -> Result<(), String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state.db.update_profile_layout(&handle, &json).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn update_top_friends(state: State<AppState>, session_token: String, json: String) -> Result<(), String> {
  let handle = check_session_rate_limit(&state, &session_token)?;
  state.db.update_top_friends(&handle, &json).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn get_karma_leaderboard(state: State<AppState>, yard: Option<String>, limit: Option<i64>) -> Result<Vec<KarmaLeaderboardEntry>, String> {
  state.db.get_karma_leaderboard(yard.as_deref(), limit.unwrap_or(10))
    .map_err(|e| AppError::from(e).to_string())
}

fn publish_repost_to_nostr(state: &AppState, reposter_handle: &str, post: &Post) {
  if post.nostr_event_id.is_empty() {
    return;
  }
  let has_relays = state.relay_manager.lock().unwrap().relay_count() > 0;
  if !has_relays {
    return;
  }
  let author_pubkey: String = {
    let conn = state.db.conn.lock().unwrap();
    conn.query_row(
      "SELECT COALESCE(pubkey, '') FROM users WHERE handle = ?1",
      params![post.author_handle],
      |r| r.get(0),
    )
    .unwrap_or_default()
  };
  let user_keys = match user_nostr_keys_for_publish(state, reposter_handle, "repost publish") {
    Some(k) => k,
    None => return,
  };
  let nostr_client = state.relay_manager.lock().unwrap().client().clone();
  let event_id = post.nostr_event_id.clone();
  let town = post.town_tag.clone();
  let author_pk = author_pubkey;

  if let Ok(rt) = tokio::runtime::Runtime::new() {
    let _ = rt.block_on(async {
      use nostr_sdk::prelude::{Tag, EventBuilder, Kind};
      let mut tag_vecs = vec![
        vec!["e".to_string(), event_id.clone()],
        vec!["t".to_string(), format!("hbcu-town:{}", town)],
        vec!["t".to_string(), "blkspace".to_string()],
      ];
      if !author_pk.is_empty() {
        tag_vecs.push(vec!["p".to_string(), author_pk]);
      }
      let nostr_tags: Vec<Tag> = tag_vecs
        .iter()
        .filter_map(|t| Tag::parse(t.clone()).ok())
        .collect();
      let event = EventBuilder::new(Kind::Repost, "")
        .tags(nostr_tags)
        .sign(&user_keys)
        .await
        .map_err(|e| format!("Repost sign: {}", e))?;
      let event_id_hex = event.id.to_hex();
      if let Ok(json) = serde_json::to_string(&event) {
        let _ = state.db.store_nostr_event_json(&event_id_hex, &json);
      }
      nostr_client.send_event(event).await.map_err(|e| format!("Repost publish: {}", e))?;
      Ok::<_, String>(())
    });
  }
}

#[tauri::command]
fn repost_post(
  state: State<AppState>,
  session_token: String,
  post_id: i64,
) -> Result<RepostResult, String> {
  let user_handle = check_session_rate_limit(&state, &session_token)?;
  let result = state
    .db
    .create_repost(&user_handle, post_id)
    .map_err(|e| AppError::from(e).to_string())?;
  if result.reposted {
    if let Ok(Some(post)) = state.db.get_post(post_id, Some(&user_handle)) {
      publish_repost_to_nostr(&state, &user_handle, &post);
    }
  }
  Ok(result)
}

#[tauri::command]
fn list_following_reposts(
  state: State<AppState>,
  session_token: String,
) -> Result<Vec<RepostFeedItem>, String> {
  let user_handle = get_handle_from_session(&state, &session_token)?;
  let following = state
    .db
    .get_following_for(&user_handle)
    .map_err(|e| AppError::from(e).to_string())?;
  state
    .db
    .list_reposts_for_handles(&following, 20, Some(&user_handle))
    .map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn get_earn_summary(state: State<AppState>, session_token: String) -> Result<EarnSummary, String> {
  let handle = get_handle_from_session(&state, &session_token)?;
  state.db.get_earn_summary(&handle).map_err(|e| AppError::from(e).to_string())
}

#[tauri::command]
fn greet(name: String) -> Result<String, String> {
  if name.len() > 50 {
    return Err("Name too long".into());
  }
  Ok(format!("Welcome to BlkSpace, {}! You're on the yard.", name))
}

#[tauri::command]
fn get_platform() -> String {
  std::env::consts::OS.to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Cold-start clock: process start before DB open / mesh work.
  tier0_benchmark::mark_process_start();

  let app_dir = instance_profile::app_dir_from_env();
  if app_dir != dirs::data_local_dir()
    .unwrap_or_else(|| std::path::PathBuf::from("."))
    .join(instance_profile::APP_DIR_NAME)
  {
    // Worth saying out loud: a non-default data directory is how a second
    // instance is run on one machine, and the other isolation the webview
    // storage and session token need is NOT covered by this path. See
    // instance_profile for the full list, and scripts/run-instances.mjs for a
    // launcher that sets all of it.
    eprintln!("[blkspace] instance data directory: {}", app_dir.display());
  }

  let database = Database::new(app_dir.clone()).expect("Failed to initialize database");
  tier0_benchmark::mark_db_open_complete();
  let blob_store = BlobStore::new(&app_dir);
  let relay_manager = RelayManager::new();

  // Iroh + relay mesh init deferred to background (yard-first boot). Set BLKSPACE_FULL_MESH=1 for eager init.
  #[cfg(feature = "iroh")]
  let iroh_slot = Mutex::new(None::<IrohNode>);
  #[cfg(not(feature = "iroh"))]
  let iroh_slot: Option<()> = None;

  let mut app_builder = tauri::Builder::default();

  #[cfg(feature = "e2e-testing")]
  {
    app_builder = app_builder.plugin(tauri_plugin_playwright::init_with_config(
      tauri_plugin_playwright::PluginConfig::new()
        .socket_path("/tmp/blkspace-playwright.sock"),
    ));
  }

  app_builder
    .manage(AppState {
      db: database,
      blob_store,
      iroh: iroh_slot,
      app_dir: app_dir.clone(),
      key_store: KeyStore::new(app_dir.clone()),
      sessions: Mutex::new(HashMap::new()),
      challenges: Mutex::new(HashMap::new()),
      rate_limiter: Mutex::new(HashMap::new()),
      relay_manager: Mutex::new(relay_manager),
      // Always seed platform intranet tags so background sync covers all HBCUs
      // once relays connect — not only a single home yard.
      relay_town_subscriptions: Mutex::new(vec![
        PLATFORM_INTRANET_TAG.to_string(),
        PLATFORM_APP_TAG.to_string(),
      ]),
      portfolio_sync_lock: Mutex::new(()),
    })
    .setup(move |app| {
      #[cfg(target_os = "macos")]
      media_capture::enable(app);

      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      // Demo seed off the critical path — first paint does not wait on INSERT batch.
      let seed_handle = app.handle().clone();
      std::thread::spawn(move || {
        let state = seed_handle.state::<AppState>();
        if let Err(e) = state.db.ensure_seeded() {
          log::warn!("Deferred demo seed failed: {e}");
        }
      });

      let handle = app.handle().clone();
      let mesh_dir = app_dir.clone();
      let full_mesh = full_mesh_startup();
      let relay_delay_ms = if full_mesh { 0 } else { 300 };
      let iroh_delay_ms = if full_mesh { 0 } else { 600 };

      // Deferred Nostr relay connect on a plain OS thread (not a tokio worker).
      // Nesting Runtime::new() on Tauri's multi-thread workers panics:
      // "Cannot start a runtime from within a runtime".
      std::thread::spawn(move || {
        if relay_delay_ms > 0 {
          std::thread::sleep(std::time::Duration::from_millis(relay_delay_ms));
        }
        let state = handle.state::<AppState>();
        let connected = {
          let mut manager = state.relay_manager.lock().unwrap();
          manager.connect_startup_relays_blocking(full_mesh)
        };
        match connected {
          Ok(urls) => {
            log::info!(
              "Deferred relay connect: {} relay(s) (full_mesh={full_mesh})",
              urls.len()
            );
            for url in &urls {
              let _ = state
                .db
                .upsert_relay_connection(url, "Public", "global", "connected");
            }
          }
          Err(e) => log::warn!("Deferred relay connect failed: {e}"),
        }
      });

      #[cfg(feature = "iroh")]
      {
        let iroh_handle = app.handle().clone();
        std::thread::spawn(move || {
          if iroh_delay_ms > 0 {
            std::thread::sleep(std::time::Duration::from_millis(iroh_delay_ms));
          }
          let rt = tokio::runtime::Runtime::new().expect("Failed to create runtime");
          match rt.block_on(IrohNode::new(mesh_dir)) {
            Ok(node) => {
              let state = iroh_handle.state::<AppState>();
              *state.iroh.lock().unwrap() = Some(node);
              log::info!("Iroh node initialized (deferred, full_mesh={full_mesh})");
            }
            Err(e) => {
              log::warn!(
                "Deferred Iroh init failed: {e}. Using local blob storage until retry on upload."
              );
            }
          }
        });
      }

      // Background sync: poll connected relays every 60s for new events
      let handle = app.handle().clone();
      tauri::async_runtime::spawn(async move {
        use nostr_sdk::prelude::{
          Filter, SingleLetterTag, Alphabet, Timestamp,
          RelayPoolNotification,
        };

        let mut interval = tokio::time::interval(std::time::Duration::from_secs(60));
        interval.tick().await; // skip immediate first tick

        loop {
          interval.tick().await;

          // Read state synchronously and release before awaiting
          let (towns, relay_count, maybe_client, cursors) = {
            let st = handle.state::<AppState>();
            let towns = st.relay_town_subscriptions.lock().unwrap().clone();
            let count = st.relay_manager.lock().unwrap().relay_count();
            let client = if count > 0 {
              Some(st.relay_manager.lock().unwrap().client().clone())
            } else {
              None
            };
            let cursors: Vec<i64> = towns
              .iter()
              .map(|town| {
                st.db
                  .relay_feed_cursor(&town_id_from_tag(town))
                  .unwrap_or(0)
              })
              .collect();
            (towns, count, client, cursors)
          };

          if relay_count == 0 || towns.is_empty() || maybe_client.is_none() {
            continue;
          }

          let client = maybe_client.unwrap();

          for (town, cursor) in towns.iter().zip(cursors.iter()) {
            let now_secs = std::time::SystemTime::now()
              .duration_since(std::time::UNIX_EPOCH)
              .unwrap_or_default()
              .as_secs();
            let since = if *cursor > 0 {
              *cursor as u64
            } else {
              now_secs.saturating_sub(7200)
            };

            let filter = Filter::new()
              .custom_tag(SingleLetterTag::lowercase(Alphabet::T), vec![town.as_str()])
              .since(Timestamp::from_secs(since));

            if client.subscribe(vec![filter], None).await.is_err() {
              continue;
            }

            let mut notifications = client.notifications();
            let deadline = tokio::time::sleep(std::time::Duration::from_secs(5));
            tokio::pin!(deadline);

            loop {
              tokio::select! {
                notification = notifications.recv() => {
                  match notification {
                    Ok(RelayPoolNotification::Event { event, relay_url, .. }) => {
                      let event_json = serde_json::to_string(&event)
                        .unwrap_or_default();
                      if event_json.is_empty() {
                        continue;
                      }
                      let st = handle.state::<AppState>();
                      let relay_town = st
                        .db
                        .get_relay_town_by_url(&relay_url.to_string())
                        .ok()
                        .flatten();
                      if ingest_validated_relay_event(
                        &st,
                        &event_json,
                        &relay_url.to_string(),
                        relay_town.as_deref(),
                      ) {
                        if let Ok(count) = st.db.count_relay_events_since((now_secs - 86400) as i64) {
                          let _ = st.relay_manager.lock().unwrap().increment_events(
                            if count > 0 { 1 } else { 0 },
                          );
                        }
                      }
                    }
                    Ok(_) => {}
                    Err(_) => break,
                  }
                }
                _ = &mut deadline => break,
              }
            }
          }
        }
      });

      // Window show path unblocked once setup returns — record shell-ready here.
      tier0_benchmark::mark_shell_ready();
      if let Some(ms) = tier0_benchmark::shell_ready_ms() {
        log::info!(
          "Tier0 cold start: shell ready in {ms}ms (target <{}ms)",
          tier0_benchmark::SHELL_READY_TARGET_MS
        );
      }

      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      greet,
      get_platform,
      get_challenge,
      login,
      login_with_stored_key,
      verify_session,
      logout,
      store_key,
      export_recovery_key,
      has_key,
      get_user,
      list_users,
      search_users,
      search_posts,
      search_communities,
      create_user,
      update_user,
      update_profile_customization,
      verify_nostr_event,
      verify_nostr_event_by_id,
      get_nostr_event_json,
      set_node_role,
      set_community_role,
      get_community_role,
      toggle_follow,
      queue_social_action,
      get_following,
      list_marketplace,
      create_marketplace_listing,
      buy_marketplace_listing,
      buy_marketplace_listing_bkspc,
      list_my_escrows,
      get_escrow,
      escrow_mark_delivered,
      escrow_confirm_release,
      escrow_open_dispute,
      escrow_refund,
      prepare_bkspc_burn_transaction,
      submit_bkspc_burn_transaction,
      get_bkspc_purchase_quote,
      mint_mix_nft,
      list_owned_nfts,
      publish_mix,
      list_posts,
      get_post,
      list_hosted_replies,
      create_post,
       sync_portfolio_once,
      sync_social_once,
       list_hosted_posts,
       get_hosted_post,
      get_user_posts,
      get_trending_feed,
      list_replies,
      create_reply,
      list_channels,
      create_channel,
      toggle_like,
      get_notifications,
      get_social_notifications,
      mark_social_notifications_read,
      get_wallet_tx,
      send_weixbucks,
      get_tokenomics_policy,
      submit_economy_appeal,
      list_economy_appeals,
      get_withdraw_eligibility,
      withdraw_to_solana,
      get_bkspc_settlement_status,
      get_network_stats,
      list_relays,
      get_recent_activity,
      get_communities,
      get_community,
      list_hbcus,
      get_hbcu,
      count_hbcus,
      upload_blob,
      get_blob_bytes,
      open_myyard_css,
      run_homework_cell,
      read_scripture,
      open_notebook_in_lazyvim,
      list_user_blobs,
      delete_blob,
      get_blob_metadata,
      create_blob_share_ticket,
      receive_blob_share_ticket,
      get_sendme_cli_info,
      get_sendme_cli_commands,
      reticulum_status,
      reticulum_announce_yard,
      reticulum_send_yard_note,
      link_pubkey,
      connect_to_relay,
      disconnect_from_relay,
      get_relay_statuses,
      list_relay_connections,
      check_relay_health,
      connect_to_default_relays,
      publish_nostr_visibility_test,
      sync_town_events,
      list_relay_events,
      list_relay_events_with_consensus,
      get_relay_network_stats,
      subscribe_to_town,
      unsubscribe_from_town,
      list_subscribed_towns,
      join_hbcu_intranet,
      get_hbcu_intranet_status,
      list_combined_feed,
      publish_relay_list,
      fetch_user_relay_list,
      e2e_prepare_profile_relay_fixture,
      announce_blob,
      publish_trending_summary,
      fetch_trending_summaries,
      pin_content,
      should_pin_content,
      list_pinned_content,
      report_pin_serve,
      claim_node_rewards,
      sync_account_content,
      add_to_offline_cache,
      remove_from_offline_cache,
      list_offline_cache,
      prefetch_content,
      queue_offline_action,
      get_pending_offline_actions,
      mark_offline_action_synced,
      clear_synced_offline_actions,
      count_pending_offline_actions,
      flush_offline_queue,
      get_nostr_outbox_status,
      get_delivery_tier,
      get_user_account_data,
      log_device_sync,
      run_tier0_benchmark,
      mark_tier0_feed_interactive,
      get_tier0_boot_timing,
      get_device_sync_history,
      record_relay_consensus,
      get_relay_consensus,
      validate_relay_consensus,
      get_relay_consensus_stats,
      get_follower_graph,
      get_star_pattern_score,
      get_network_centrality,
      get_follower_velocity,
      get_self_interaction_score,
      get_content_similarity_score,
      get_temporal_pattern_score,
      calculate_malicious_intent_vector,
      get_malicious_intent_scores,
      recalculate_all_malicious_intent_scores,
      join_yard,
      leave_yard,
      is_yard_member,
      list_yard_members,
      list_community_roles,
      list_yard_events,
      create_yard_event,
      rsvp_yard_event,
      cancel_yard_event_rsvp,
      list_event_guests,
      check_in_event_guest,
      list_open_to_opportunities,
      list_club_templates,
      apply_club_template,
      list_applied_club_templates,
      list_reading_circles,
      create_reading_circle,
      join_reading_circle,
      set_reading_current,
      add_reading_entry,
      list_reading_entries,
      list_tournaments,
      create_tournament,
      register_tournament,
      list_tournament_entrants,
      generate_tournament_bracket,
      list_tournament_matches,
      report_tournament_match,
      broadcast_opportunity_to_yard,
      studio_list_collections,
      studio_create_collection,
      studio_add_collection_item,
      studio_list_collection_items,
      studio_list_my_shoots,
      studio_list_client_deliveries,
      studio_create_shoot,
      studio_add_shoot_asset,
      studio_list_shoot_assets,
      studio_publish_shoot,
      studio_grant_access,
      studio_purchase_access,
      studio_export_manifest,
      studio_get_shoot,
      create_wall_post,
      list_wall_posts,
      approve_wall_post,
      update_pro_profile,
      update_profile_layout,
      update_top_friends,
      get_karma_leaderboard,
      get_earn_summary,
      repost_post,
      list_following_reposts,
      connect_list_orgs,
      connect_get_org,
      connect_create_org,
      connect_list_opportunities,
      connect_get_opportunity,
      connect_create_opportunity,
      connect_express_interest,
      connect_list_interests,
      connect_inbox,
      connect_my_interests,
      connect_set_interest_status,
      connect_complete_interest,
      connect_yard_cred,
      send_secure_dm,
      list_secure_dm_threads,
      list_secure_dm_messages,
      block_secure_dm,
      upsert_institutional_claim,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
