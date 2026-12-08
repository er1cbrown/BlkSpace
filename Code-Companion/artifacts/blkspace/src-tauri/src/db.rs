use crate::sqlite::{
  Connection, Error as SqlError, OptionalExtension, Result, Row, ToSql,
};
use crate::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug)]
#[allow(dead_code)]
pub enum AppError {
  Validation(String),
  Database(()),
}

impl std::fmt::Display for AppError {
  fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
    match self {
      AppError::Validation(msg) => write!(f, "{}", msg),
      AppError::Database(_) => write!(f, "A database error occurred"),
    }
  }
}

impl From<SqlError> for AppError {
  fn from(e: SqlError) -> Self {
    match e {
      SqlError::SqliteFailure(crate::sqlite::ErrorCode::ConstraintViolation, _) => {
        AppError::Validation("That handle is already taken".into())
      }
      SqlError::InvalidParameterName(msg) => AppError::Validation(msg),
      _ => AppError::Database(()),
    }
  }
}

pub fn validate_handle(handle: &str) -> Result<(), AppError> {
  if handle.is_empty() || handle.len() > 30 {
    return Err(AppError::Validation("Handle must be 1-30 characters".into()));
  }
  if !handle.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') {
    return Err(AppError::Validation("Handle can only contain letters, numbers, underscores, and hyphens".into()));
  }
  Ok(())
}

pub fn validate_display_name(name: &str) -> Result<(), AppError> {
  if name.is_empty() || name.len() > 50 {
    return Err(AppError::Validation("Display name must be 1-50 characters".into()));
  }
  Ok(())
}

pub fn validate_content(content: &str) -> Result<(), AppError> {
  if content.is_empty() || content.len() > 5000 {
    return Err(AppError::Validation("Content must be 1-5000 characters".into()));
  }
  Ok(())
}

/// Text and/or media — social posts can be media-only.
pub fn validate_post_body(content: &str, media_count: usize) -> Result<(), AppError> {
  if content.len() > 5000 {
    return Err(AppError::Validation("Content must be under 5000 characters".into()));
  }
  if content.trim().is_empty() && media_count == 0 {
    return Err(AppError::Validation(
      "Write something or attach a file to post".into(),
    ));
  }
  Ok(())
}

pub fn validate_bio(bio: &str) -> Result<(), AppError> {
  if bio.len() > 500 {
    return Err(AppError::Validation("Bio must be under 500 characters".into()));
  }
  Ok(())
}

pub fn validate_town(town: &str) -> Result<(), AppError> {
  // Catalog ids up to 32 chars (e.g. morehouse-school-of-medicine); leave headroom.
  if town.is_empty() || town.len() > 48 {
    return Err(AppError::Validation(
      "Town / yard id must be 1-48 characters".into(),
    ));
  }
  if !town
    .chars()
    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
  {
    return Err(AppError::Validation(
      "Town / yard id can only contain letters, numbers, underscores, and hyphens".into(),
    ));
  }
  Ok(())
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct User {
  pub id: i64,
  pub handle: String,
  pub display_name: String,
  pub bio: String,
  pub avatar_url: String,
  pub university: String,
  pub town: String,
  pub followers_count: i64,
  pub following_count: i64,
  pub weix_bucks: i64,
  pub pubkey: String,
  pub engagement_quality: f64,
  pub theme_id: i64,
  pub music_hash: String,
  pub node_role: String,
  pub created_at: String,
  pub post_karma: i64,
  pub comment_karma: i64,
  pub pro_profile_json: String,
  pub profile_layout_json: String,
  pub top_friends_json: String,
}

const USER_SELECT: &str = "SELECT id, handle, display_name, bio, avatar_url, university, town,
              followers_count, following_count, weix_bucks, pubkey,
              engagement_quality, theme_id, music_hash, node_role, created_at,
              COALESCE(post_karma, 0), COALESCE(comment_karma, 0),
              COALESCE(pro_profile_json, '{}'), COALESCE(profile_layout_json, '{}'),
              COALESCE(top_friends_json, '[]')
       FROM users";

fn map_user_row(row: &Row) -> Result<User> {
  Ok(User {
    id: row.get(0)?,
    handle: row.get(1)?,
    display_name: row.get(2)?,
    bio: row.get(3)?,
    avatar_url: row.get(4)?,
    university: row.get(5)?,
    town: row.get(6)?,
    followers_count: row.get(7)?,
    following_count: row.get(8)?,
    weix_bucks: row.get(9)?,
    pubkey: row.get(10)?,
    engagement_quality: row.get(11)?,
    theme_id: row.get(12)?,
    music_hash: row.get(13)?,
    node_role: row.get(14)?,
    created_at: row.get(15)?,
    post_karma: row.get(16)?,
    comment_karma: row.get(17)?,
    pro_profile_json: row.get(18)?,
    profile_layout_json: row.get(19)?,
    top_friends_json: row.get(20)?,
  })
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct KarmaLeaderboardEntry {
  pub handle: String,
  pub display_name: String,
  pub post_karma: i64,
  pub comment_karma: i64,
  pub town: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WallPost {
  pub id: i64,
  pub wall_owner_handle: String,
  pub author_handle: String,
  pub author_display_name: String,
  pub content: String,
  pub approved: bool,
  pub created_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EarnSummary {
  pub total_wb: i64,
  pub post_karma: i64,
  pub comment_karma: i64,
  pub yards_joined: i64,
  pub uploads_count: i64,
  /// Lifetime contribution XP (never spendable).
  pub contribution_xp: i64,
  /// 0=newcomer 1=contributor 2=creator 3=steward
  pub tier: i64,
  pub tier_label: String,
  /// Daily WB earn cap for this tier (after progression v2).
  pub daily_cap_wb: i64,
  pub earned_today_wb: i64,
}

/// Actual WB/karma granted by a single action (for honest client toasts).
#[derive(Debug, Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct EarnResult {
  pub wb: i64,
  /// WB attempted before daily cap clipping (for cap-aware UI toasts).
  pub wb_nominal: i64,
  pub karma_post: i64,
  pub karma_comment: i64,
  pub throttled: bool,
  pub daily_cap_limited: bool,
}

impl EarnResult {
  pub fn build(
    wb_nominal: i64,
    wb_actual: i64,
    karma_post_nominal: i64,
    karma_comment_nominal: i64,
    throttled: bool,
  ) -> Self {
    Self {
      wb: wb_actual,
      wb_nominal,
      karma_post: if throttled { 0 } else { karma_post_nominal },
      karma_comment: if throttled { 0 } else { karma_comment_nominal },
      throttled,
      daily_cap_limited: !throttled && wb_nominal > 0 && wb_actual < wb_nominal,
    }
  }
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CreatePostResult {
  pub post: Post,
  pub earn: EarnResult,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CreateReplyResult {
  pub reply: Reply,
  pub earn: EarnResult,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ToggleLikeResult {
  pub liked: bool,
  pub author_handle: Option<String>,
  pub author_earn: EarnResult,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct JoinYardResult {
  pub joined: bool,
  pub earn: EarnResult,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct YardEvent {
  pub id: i64,
  pub community_id: String,
  pub title: String,
  pub description: String,
  pub location: String,
  pub starts_at: String,
  pub ends_at: Option<String>,
  pub created_by: String,
  pub created_by_display_name: String,
  pub rsvp_count: i64,
  pub going_count: i64,
  pub waitlist_count: i64,
  pub user_rsvp: Option<String>,
  pub capacity: Option<i64>,
  pub org_id: Option<String>,
  pub org_name: Option<String>,
  pub requires_org_member: bool,
  pub ticket_price_wb: i64,
  pub event_kind: String,
  pub user_ticket_code: Option<String>,
  pub user_waitlisted: bool,
  pub user_checked_in: bool,
  pub spots_remaining: Option<i64>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CommunityRoleEntry {
  pub handle: String,
  pub role: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RsvpYardEventResult {
  pub rsvped: bool,
  pub status: String,
  pub earn: EarnResult,
  pub ticket_code: Option<String>,
  pub waitlisted: bool,
  pub paid_wb: i64,
  pub pass: Option<serde_json::Value>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WallPostResult {
  pub wall_post: WallPost,
  pub earn: EarnResult,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ApproveWallPostResult {
  pub approved: bool,
  pub earn: EarnResult,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UploadBlobResult {
  pub hash: String,
  pub cid: Option<String>,
  pub filename: String,
  pub mime_type: String,
  pub file_size: i64,
  pub uploader_handle: String,
  pub created_at: String,
  pub earn: EarnResult,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BlobRecord {
  pub id: i64,
  pub hash: String,
  pub cid: Option<String>,
  pub filename: String,
  pub mime_type: String,
  pub file_size: i64,
  pub uploader_handle: String,
  pub created_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Post {
  pub id: i64,
  pub author_handle: String,
  pub author_display_name: String,
  pub author_avatar_url: String,
  pub content: String,
  pub town_tag: String,
  pub channel_id: String,
  pub replies_count: i64,
  pub reposts_count: i64,
  pub likes_count: i64,
  pub liked: bool,
  pub reposted: bool,
  pub media_blobs: Vec<String>,
  pub nostr_event_id: String,
  pub relay_url: String,
  pub created_at: String,
  /// Author engagement quality (0–1.5); used by FYP ranking.
  pub engagement_quality: f64,
  /// Cached MIDF overall score (0–1); higher = more suspicious.
  pub malicious_score: f64,
  /// `low` | `medium` | `high` from MIDF thresholds.
  pub risk_level: String,
  /// `local` rows are editable/offline-first; `hosted` rows are read-only cache rows.
  pub sync_source: String,
}

/// A validated row returned by the hosted portfolio API.
#[derive(Debug, Clone)]
pub struct CloudPostRecord {
  pub post_uid: String,
  pub remote_id: String,
  pub author_handle: String,
  pub author_pubkey: String,
  pub content: String,
  pub town_tag: String,
  pub channel_id: String,
  pub media_blobs: Vec<String>,
  pub likes_count: i64,
  pub replies_count: i64,
  pub reposts_count: i64,
  pub liked: bool,
  pub reposted: bool,
  pub viewer_state: bool,
  pub created_at: String,
  pub updated_at: String,
  pub revision: i64,
}

#[derive(Debug, Clone)]
pub struct HostedOutboxItem {
  pub id: i64,
  pub post_uid: String,
  pub local_post_id: i64,
  pub author_handle: String,
  pub author_pubkey: String,
  pub payload: String,
}

/// One durable, already-signed Nostr event waiting to be accepted by a relay.
/// The event id is fixed at sign time, so retries republish the exact same event
/// instead of creating a second post/event pair.
#[derive(Debug, Clone)]
pub struct NostrOutboxItem {
  pub event_id: String,
  pub local_post_id: i64,
  pub author_handle: String,
  pub event_json: String,
  pub attempt_count: i64,
}

#[derive(Debug, Clone)]
pub struct HostedSocialOutboxItem {
  pub id: i64,
  pub action_uid: String,
  pub actor_pubkey: String,
  pub action_type: String,
  pub post_uid: Option<String>,
  pub target_handle: Option<String>,
  pub target_pubkey: Option<String>,
  pub desired_state: Option<bool>,
  pub reply_uid: Option<String>,
  pub content: Option<String>,
  pub base_revision: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostedFollowing {
  pub target_pubkey: String,
  pub target_handle: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostedSocialState {
  pub post_uid: String,
  pub liked: bool,
  pub reposted: bool,
  pub likes_count: i64,
  pub replies_count: i64,
  pub reposts_count: i64,
  pub revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostedReply {
  pub reply_uid: String,
  pub post_uid: String,
  pub author_handle: String,
  pub author_pubkey: String,
  pub content: String,
  pub created_at: String,
  #[serde(default)]
  pub pending: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostedNotification {
  #[serde(alias = "notificationId", alias = "notification_id", alias = "id")]
  pub notification_uid: String,
  pub actor_pubkey: String,
  pub actor_handle: String,
  #[serde(alias = "type", alias = "notificationType", alias = "notification_type")]
  pub kind: String,
  pub post_uid: Option<String>,
  pub reply_uid: Option<String>,
  pub message: String,
  pub created_at: String,
  pub unread: bool,
}

/// Default page size for feed queries (Tier 0 pagination).
pub const DEFAULT_POST_PAGE_SIZE: i64 = 20;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PaginatedPosts {
  pub posts: Vec<Post>,
  pub has_more: bool,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
  pub id: i64,
  pub post_id: i64,
  pub author_handle: String,
  pub author_display_name: String,
  pub author_avatar_url: String,
  pub content: String,
  pub created_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
  pub id: i64,
  pub user_handle: String,
  pub notification_type: String,
  pub from_handle: String,
  pub from_display_name: String,
  pub message: String,
  pub unread: bool,
  pub created_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WalletTx {
  pub id: i64,
  pub user_handle: String,
  pub tx_type: String,
  pub amount: i64,
  pub description: String,
  pub balance_after: i64,
  pub created_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Community {
  pub id: String,
  pub name: String,
  pub school: String,
  pub location: String,
  pub description: String,
  pub members: i64,
  pub color: String,
  /// Campus pack purchased on Yard Sale — full community skin live for all visitors.
  pub pack_active: bool,
  pub purchase_count: i64,
  pub pack_id: String,
  /// public | private (from hbcus catalog table)
  #[serde(default)]
  pub control: String,
  /// US state / territory code
  #[serde(default)]
  pub state: String,
  #[serde(default)]
  pub founded: i64,
  #[serde(default)]
  pub short_name: String,
}

/// Directory row for HBCU catalog (DB-backed).
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HbcuRow {
  pub id: String,
  pub school: String,
  pub short_name: String,
  pub city: String,
  pub state: String,
  pub founded: i64,
  pub control: String,
  pub yard_label: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
  pub id: String,
  pub community_id: String,
  pub name: String,
  pub description: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Relay {
  pub id: i64,
  pub name: String,
  pub university: String,
  pub town: String,
  pub status: String,
  pub uptime_percent: f64,
  pub connected_peers: i64,
  pub events_per_hour: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RelayConnectionRecord {
  pub id: i64,
  pub url: String,
  pub name: String,
  pub town: String,
  pub status: String,
  pub connected_at: Option<String>,
  pub created_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RelayEventRecord {
  pub id: i64,
  pub event_id: String,
  pub relay_url: String,
  pub kind: i64,
  pub pubkey: String,
  pub content: String,
  pub tags: String,
  pub created_at_unix: i64,
  pub first_seen: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CrossTownEvent {
  pub id: String,
  pub event_id: String,
  pub pubkey: String,
  pub content: String,
  pub town_tag: String,
  pub relay_url: String,
  pub created_at: String,
  pub created_at_unix: i64,
  /// True when ≥2 relays agree on content hash (cache-poisoning defense).
  pub consensus_valid: bool,
  /// Agreement percent across relays that saw this event.
  pub consensus_agreement: f64,
  /// MIDF overall score for known pubkey (0 if unknown).
  pub malicious_score: f64,
  /// `low` | `medium` | `high` from MIDF thresholds.
  pub risk_level: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepostResult {
  pub reposted: bool,
  pub reposts_count: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepostFeedItem {
  pub reposter_handle: String,
  pub reposter_display_name: String,
  pub reposted_at: String,
  pub post: Post,
}

/// Max WeixBucks earn per user per rolling 24h (see reward-formulas.md).
pub const DAILY_WB_EARN_CAP: i64 = 250;

/// Published platform fees — see docs/tokenomics-policy.md.
pub const TIP_PLATFORM_FEE_BPS: i64 = 200;
/// MIDF overall_score above this → 0 WB earn (appeal path in-app).
pub const MIDF_EARN_THROTTLE_THRESHOLD: f64 = 0.7;
pub const MARKETPLACE_PLATFORM_FEE_BPS: i64 = 500;
pub const WITHDRAW_SETTLEMENT_FEE_BPS: i64 = 100;

/// One whole BKSPC. A smaller balance stays WeixBucks and is rejected at the mint.
pub const MIN_WITHDRAW_WB: i64 = 1000;
pub const MIN_ACCOUNT_AGE_DAYS: i64 = 7;
pub const MIN_WITHDRAW_KARMA: i64 = 10;
pub const MIN_WITHDRAW_POSTS: i64 = 3;
/// Yard Cred floor before withdraw-to-settlement (credibility-before-finance).
pub const MIN_WITHDRAW_YARD_CRED: i64 = 15;
pub const WEEKLY_WITHDRAW_CAP_WB: i64 = 1000;
pub const WITHDRAW_COOLDOWN_DAYS: i64 = 7;
pub const BKSPC_SYMBOL: &str = "BKSPC";
pub const BKSPC_NAME: &str = "BlkSpace Settlement";
pub const WB_TO_BKSPC_RATIO: i64 = 1000;
const WITHDRAW_TX_PREFIX: &str = "Withdrawn to Solana";
/// Marks a `wallet_tx` earn row that returns credits after a failed on-chain settlement.
const VOID_REFUND_PREFIX: &str = "Settlement failed refund";

/// Published economy policy — see docs/economy-uniform-model.md.
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TokenomicsPolicy {
  pub model: String,
  pub uniform_model: String,
  pub soft_currency_symbol: String,
  pub soft_currency_name: String,
  pub marketplace_enabled: bool,
  pub tip_fee_bps: i64,
  pub marketplace_fee_bps: i64,
  pub withdraw_settlement_fee_bps: i64,
  pub daily_earn_cap_wb: i64,
  pub min_withdraw_wb: i64,
  pub weekly_withdraw_cap_wb: i64,
  pub wb_to_bkspc_ratio: i64,
  pub bkspc_symbol: String,
  pub bkspc_name: String,
  pub midf_throttle_threshold: f64,
  pub wb_purchasable: bool,
  pub bkspc_tradable_after_counsel: bool,
  pub treasury_mint_only: bool,
  pub on_chain_ready: bool,
  /// Only asset earned WeixBucks can settle into.
  pub cash_out_asset: String,
  /// Cluster that cash-out is allowed to mint on. Mainnet stays closed until a funded mint exists.
  pub cash_out_network: String,
  /// Separate asset. Earning WeixBucks does not mint or convert into it.
  pub separate_asset: String,
  pub separate_asset_chain: String,
  pub wb_converts_to_separate_asset: bool,
  pub never_rules: Vec<String>,
}

impl TokenomicsPolicy {
  pub fn published() -> Self {
    Self {
      model: "blkspace-published".into(),
      uniform_model: "creator-marketplace".into(),
      soft_currency_symbol: "WB".into(),
      soft_currency_name: "WeixBucks".into(),
      marketplace_enabled: true,
      tip_fee_bps: TIP_PLATFORM_FEE_BPS,
      marketplace_fee_bps: MARKETPLACE_PLATFORM_FEE_BPS,
      withdraw_settlement_fee_bps: WITHDRAW_SETTLEMENT_FEE_BPS,
      daily_earn_cap_wb: DAILY_WB_EARN_CAP,
      min_withdraw_wb: MIN_WITHDRAW_WB,
      weekly_withdraw_cap_wb: WEEKLY_WITHDRAW_CAP_WB,
      wb_to_bkspc_ratio: WB_TO_BKSPC_RATIO,
      bkspc_symbol: BKSPC_SYMBOL.into(),
      bkspc_name: BKSPC_NAME.into(),
      midf_throttle_threshold: MIDF_EARN_THROTTLE_THRESHOLD,
      wb_purchasable: false,
      bkspc_tradable_after_counsel: true,
      treasury_mint_only: true,
      on_chain_ready: false,
      cash_out_asset: BKSPC_SYMBOL.into(),
      cash_out_network: "solana-devnet".into(),
      separate_asset: "BI9".into(),
      separate_asset_chain: "Ethereum".into(),
      wb_converts_to_separate_asset: false,
      never_rules: vec![
        "WB is earn-only — not sold for USD".into(),
        "Creators sell in the marketplace for WB; platform fee applies".into(),
        "Karma is reputation only — never spendable".into(),
        "BKSPC is the only creator cash-out of earned WeixBucks, at the published ratio, on devnet until a funded mint exists.".into(),
        "BI9 is a separate asset. Earning WeixBucks does not mint or convert into BI9.".into(),
        "Fees, caps, and throttle rules are always visible in wallet".into(),
      ],
    }
  }
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EconomyAppeal {
  pub id: i64,
  pub handle: String,
  pub appeal_type: String,
  pub reason: String,
  pub status: String,
  pub created_at: String,
}

pub fn calc_platform_fee(amount: i64, fee_bps: i64) -> i64 {
  if amount <= 0 || fee_bps <= 0 {
    return 0;
  }
  amount * fee_bps / 10000
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WithdrawEligibility {
  pub eligible: bool,
  pub reasons: Vec<String>,
  pub min_amount_wb: i64,
  pub weekly_cap_wb: i64,
  pub weekly_withdrawn_wb: i64,
  pub weekly_remaining_wb: i64,
  pub cooldown_days: i64,
  pub days_until_next_withdraw: i64,
  pub account_age_days: i64,
  pub min_account_age_days: i64,
  pub total_karma: i64,
  pub min_karma: i64,
  pub post_count: i64,
  pub min_posts: i64,
  pub balance_wb: i64,
  pub yard_cred: i64,
  pub min_yard_cred: i64,
  pub wb_to_bkspc_ratio: i64,
  pub bkspc_symbol: String,
  pub bkspc_name: String,
  /// Devnet/simulated only until counsel approves mainnet.
  pub on_chain_ready: bool,
}

fn parse_db_timestamp(s: &str) -> Option<chrono::DateTime<chrono::Utc>> {
  chrono::DateTime::parse_from_rfc3339(s)
    .ok()
    .map(|dt| dt.with_timezone(&chrono::Utc))
    .or_else(|| {
      chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S")
        .ok()
        .map(|ndt| ndt.and_utc())
    })
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NetworkStats {
  pub online_relays: i64,
  pub total_relays: i64,
  pub total_users: i64,
  pub active_towns: i64,
  pub weix_bucks_in_circulation: i64,
  pub events_last_24h: i64,
}

pub struct Database {
  pub conn: Mutex<Connection>,
}

/// Bump when additive migrations change; skips repeated ALTER TABLE on warm boot.
const SCHEMA_VERSION: i32 = 15;

/// Tier 0 page cache in KiB (negative PRAGMA cache_size = KiB).
/// Default 8 MiB — was 64 MiB which is too heavy for 4 GB laptops.
/// Override: `BLKSPACE_DB_CACHE_KIB=16384` (or any positive integer).
fn tier0_cache_kib() -> i64 {
  std::env::var("BLKSPACE_DB_CACHE_KIB")
    .ok()
    .and_then(|s| s.parse().ok())
    .filter(|&n| n > 0)
    .unwrap_or(8 * 1024)
}

/// Low-RAM SQLite/Turso pragmas. Each statement is best-effort (engine may ignore).
fn apply_tier0_pragmas(conn: &Connection) {
  let cache = tier0_cache_kib();
  // WAL + NORMAL = good durability without full fsync every write (Tier 0 disks).
  let _ = conn.execute("PRAGMA journal_mode=WAL", ());
  let _ = conn.execute("PRAGMA synchronous=NORMAL", ());
  // Small page cache — primary RAM control for embedded Turso on 4–8 GB machines.
  let _ = conn.execute(&format!("PRAGMA cache_size=-{cache}"), ());
  // Prefer disk temp under memory pressure (Tier 0).
  let _ = conn.execute("PRAGMA temp_store=FILE", ());
  // Avoid large mmap regions on low-RAM Windows.
  let _ = conn.execute("PRAGMA mmap_size=0", ());
  // Soft limit on busy waits (milliseconds) if supported.
  let _ = conn.execute("PRAGMA busy_timeout=3000", ());
}

fn unix_to_sqlite_utc(unix: i64) -> String {
  chrono::DateTime::from_timestamp(unix, 0)
    .map(|dt| dt.format("%Y-%m-%d %H:%M:%S").to_string())
    .unwrap_or_else(|| "1970-01-01 00:00:00".to_string())
}

impl Database {
  /// Fast open for app boot — schema only; demo seed runs on a background thread.
  pub fn new(app_dir: PathBuf) -> Result<Self> {
    Self::open(app_dir, false)
  }

  /// Test-only constructor: fresh schema without demo seed data.
  #[cfg(test)]
  pub fn new_for_test(app_dir: PathBuf) -> Result<Self> {
    Self::open(app_dir, false)
  }

  /// Idempotent demo content + pubkey backfill (safe to call from background seed thread).
  pub fn ensure_seeded(&self) -> Result<()> {
    self.seed()?;
    self.backfill_demo_pubkeys()?;
    let conn = self.conn.lock().unwrap();
    let _ = crate::secure_dm::ensure_schema(&conn);
    crate::connect::seed_demo(&conn)?;
    crate::escrow::seed_fashion_demo(&conn)?;
    crate::events_ticketing::seed_service_events(&conn)?;
    crate::club_activities::seed_demo(&conn)?;
    crate::studio::seed_demo(&conn)?;
    Ok(())
  }

  /// Faculty / org lead whose lab targets this yard can host events.
  pub fn connect_is_org_lead_on_yard(&self, handle: &str, yard_id: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let n: i64 = conn.query_row(
      "SELECT COUNT(*) FROM connect_orgs o
       WHERE o.yard_id = ?1 AND (
         o.created_by = ?2
         OR EXISTS (
           SELECT 1 FROM connect_org_members m
           WHERE m.org_id = o.id AND m.handle = ?2 AND m.role IN ('owner','lead')
         )
       )",
      params![yard_id, handle],
      |r| r.get(0),
    )?;
    Ok(n > 0)
  }

  pub fn send_secure_dm(
    &self,
    from: &str,
    to: &str,
    body: &str,
    phi_ack: bool,
    ethical_ack: bool,
  ) -> Result<crate::secure_dm::SecureDmMessage> {
    let conn = self.conn.lock().unwrap();
    let _ = crate::secure_dm::ensure_schema(&conn);
    crate::secure_dm::send_dm(&conn, from, to, body, phi_ack, ethical_ack)
  }

  pub fn list_secure_dm_threads(
    &self,
    me: &str,
  ) -> Result<Vec<crate::secure_dm::SecureDmThread>> {
    let conn = self.conn.lock().unwrap();
    let _ = crate::secure_dm::ensure_schema(&conn);
    crate::secure_dm::list_threads(&conn, me)
  }

  pub fn list_secure_dm_messages(
    &self,
    me: &str,
    peer: &str,
  ) -> Result<Vec<crate::secure_dm::SecureDmMessage>> {
    let conn = self.conn.lock().unwrap();
    let _ = crate::secure_dm::ensure_schema(&conn);
    crate::secure_dm::list_messages(&conn, me, peer)
  }

  pub fn block_secure_dm(&self, me: &str, peer: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    let _ = crate::secure_dm::ensure_schema(&conn);
    crate::secure_dm::block_user(&conn, me, peer)
  }

  pub fn upsert_institutional_claim(
    &self,
    handle: &str,
    institution: &str,
    role: &str,
    email_domain: &str,
    claim_level: &str,
    no_phi: bool,
    ethical: bool,
    contact_email: &str,
  ) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    let _ = crate::secure_dm::ensure_schema(&conn);
    crate::secure_dm::upsert_institutional_claim(
      &conn,
      handle,
      institution,
      role,
      email_domain,
      claim_level,
      no_phi,
      ethical,
      contact_email,
    )
  }

  // ─── ProjectConnectBKSPC ─────────────────────────────────

  pub fn connect_list_orgs(
    &self,
    org_type: Option<&str>,
  ) -> Result<Vec<crate::connect::ConnectOrg>> {
    let conn = self.conn.lock().unwrap();
    crate::connect::list_orgs(&conn, org_type)
  }

  pub fn connect_get_org(&self, id: &str) -> Result<Option<crate::connect::ConnectOrg>> {
    let conn = self.conn.lock().unwrap();
    crate::connect::get_org(&conn, id)
  }

  pub fn connect_create_org(
    &self,
    id: &str,
    slug: &str,
    name: &str,
    org_type: &str,
    yard_id: &str,
    description: &str,
    created_by: &str,
  ) -> Result<crate::connect::ConnectOrg> {
    let conn = self.conn.lock().unwrap();
    crate::connect::create_org(&conn, id, slug, name, org_type, yard_id, description, created_by)
  }

  pub fn connect_list_opportunities(
    &self,
    org_id: Option<&str>,
    org_type: Option<&str>,
  ) -> Result<Vec<crate::connect::ConnectOpportunity>> {
    let conn = self.conn.lock().unwrap();
    crate::connect::list_opportunities(&conn, org_id, org_type)
  }

  pub fn connect_get_opportunity(
    &self,
    id: i64,
  ) -> Result<Option<crate::connect::ConnectOpportunity>> {
    let conn = self.conn.lock().unwrap();
    crate::connect::get_opportunity(&conn, id)
  }

  pub fn connect_create_opportunity(
    &self,
    org_id: &str,
    title: &str,
    description: &str,
    duration_text: &str,
    tags_json: &str,
    created_by: &str,
  ) -> Result<crate::connect::ConnectOpportunity> {
    let conn = self.conn.lock().unwrap();
    crate::connect::create_opportunity(
      &conn,
      org_id,
      title,
      description,
      duration_text,
      tags_json,
      created_by,
    )
  }

  pub fn connect_express_interest(
    &self,
    opportunity_id: i64,
    handle: &str,
    message: &str,
    skills: &str,
    classification: &str,
    gpa: &str,
    gpa_shared: bool,
  ) -> Result<crate::connect::ConnectInterest> {
    let conn = self.conn.lock().unwrap();
    crate::connect::express_interest(
      &conn,
      opportunity_id,
      handle,
      message,
      skills,
      classification,
      gpa,
      gpa_shared,
    )
  }

  pub fn connect_list_interests(
    &self,
    opportunity_id: i64,
  ) -> Result<Vec<crate::connect::ConnectInterest>> {
    let conn = self.conn.lock().unwrap();
    crate::connect::list_interests_for_opportunity(&conn, opportunity_id)
  }

  pub fn connect_inbox(
    &self,
    lead_handle: &str,
  ) -> Result<Vec<crate::connect::ConnectInterest>> {
    let conn = self.conn.lock().unwrap();
    crate::connect::list_inbox_for_lead(&conn, lead_handle)
  }

  pub fn connect_my_interests(
    &self,
    applicant_handle: &str,
  ) -> Result<Vec<crate::connect::ConnectInterest>> {
    let conn = self.conn.lock().unwrap();
    crate::connect::list_interests_for_handle(&conn, applicant_handle)
  }

  pub fn connect_set_interest_status(
    &self,
    interest_id: i64,
    actor_handle: &str,
    status: &str,
  ) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    crate::connect::set_interest_status(&conn, interest_id, actor_handle, status)
  }

  pub fn connect_complete_interest(
    &self,
    interest_id: i64,
    from_handle: &str,
    note: &str,
  ) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    crate::connect::complete_interest(&conn, interest_id, from_handle, note)
  }

  pub fn connect_yard_cred(&self, handle: &str) -> Result<crate::connect::YardCred> {
    let conn = self.conn.lock().unwrap();
    crate::connect::get_yard_cred(&conn, handle)
  }

  fn open(app_dir: PathBuf, seed_now: bool) -> Result<Self> {
    std::fs::create_dir_all(&app_dir).ok();
    let db_path = app_dir.join("blkspace.db");
    let conn = Connection::open(db_path)?;
    apply_tier0_pragmas(&conn);
    let db = Database { conn: Mutex::new(conn) };
    db.initialize()?;
    if seed_now {
      db.ensure_seeded()?;
    }
    Ok(db)
  }

  fn schema_version(conn: &Connection) -> Result<i32> {
    conn.execute(
      "CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)",
      (),
    )?;
    let version: Result<String, _> = conn.query_row(
      "SELECT value FROM app_meta WHERE key = 'schema_version'", (),
      |r| r.get(0),
    );
    Ok(version
      .ok()
      .and_then(|s| s.parse().ok())
      .unwrap_or(0))
  }

  fn set_schema_version(conn: &Connection, version: i32) -> Result<()> {
    conn.execute(
      "INSERT INTO app_meta (key, value) VALUES ('schema_version', ?1)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      params![version.to_string()],
    )?;
    Ok(())
  }

  fn run_migrations(conn: &Connection) -> Result<()> {
    // Migrate existing databases (run once per schema version bump)
    let _ = conn.execute("ALTER TABLE users ADD COLUMN pubkey TEXT DEFAULT ''", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN engagement_quality REAL DEFAULT 1.0", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN last_action_unix INTEGER DEFAULT 0", ());
    let _ = conn.execute("CREATE INDEX IF NOT EXISTS idx_users_pubkey ON users(pubkey)", ());
    let _ = conn.execute("ALTER TABLE posts ADD COLUMN media_blobs TEXT DEFAULT '[]'", ());
    let _ = conn.execute("CREATE INDEX IF NOT EXISTS idx_blobs_uploader ON blobs(uploader_handle)", ());
    let _ = conn.execute("ALTER TABLE posts ADD COLUMN nostr_event_id TEXT DEFAULT ''", ());
    let _ = conn.execute("ALTER TABLE posts ADD COLUMN relay_url TEXT DEFAULT ''", ());
    let _ = conn.execute("ALTER TABLE blobs ADD COLUMN cid TEXT", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN node_role TEXT DEFAULT ''", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN relay_uptime_hours INTEGER DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN theme_id INTEGER DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN music_hash TEXT DEFAULT ''", ());
    let _ = conn.execute("ALTER TABLE posts ADD COLUMN channel_id TEXT DEFAULT ''", ());
    let _ = conn.execute("ALTER TABLE posts ADD COLUMN post_uid TEXT", ());
    let _ = conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_post_uid ON posts(post_uid) WHERE post_uid IS NOT NULL AND post_uid != ''", ());
    let _ = conn.execute("UPDATE posts SET post_uid = 'legacy:' || id WHERE post_uid IS NULL OR post_uid = ''", ());
    let _ = conn.execute("ALTER TABLE replies ADD COLUMN reply_uid TEXT", ());
    let _ = conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_replies_reply_uid ON replies(reply_uid) WHERE reply_uid IS NOT NULL AND reply_uid != ''", ());
    let _ = conn.execute("UPDATE replies SET reply_uid = 'legacy:' || id WHERE reply_uid IS NULL OR reply_uid = ''", ());
    let _ = conn.execute("ALTER TABLE hosted_posts ADD COLUMN likes_count INTEGER NOT NULL DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE hosted_posts ADD COLUMN replies_count INTEGER NOT NULL DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE hosted_posts ADD COLUMN reposts_count INTEGER NOT NULL DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE hosted_posts ADD COLUMN liked INTEGER NOT NULL DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE hosted_posts ADD COLUMN reposted INTEGER NOT NULL DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE hosted_social_outbox ADD COLUMN target_pubkey TEXT", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN post_karma INTEGER DEFAULT 0", ());
    let _ = conn.execute("ALTER TABLE users ADD COLUMN comment_karma INTEGER DEFAULT 0", ());
    let _ = conn.execute(
      "ALTER TABLE users ADD COLUMN pro_profile_json TEXT DEFAULT '{}'",
      (),
    );
    let _ = conn.execute(
      "ALTER TABLE users ADD COLUMN profile_layout_json TEXT DEFAULT '{}'",
      (),
    );
    let _ = conn.execute(
      "ALTER TABLE users ADD COLUMN top_friends_json TEXT DEFAULT '[]'",
      (),
    );
    let _ = conn.execute(
      "ALTER TABLE marketplace_listings ADD COLUMN nft_mint TEXT",
      (),
    );
    let _ = conn.execute(
      "ALTER TABLE marketplace_listings ADD COLUMN payment_tx TEXT",
      (),
    );
    let _ = conn.execute(
      "ALTER TABLE marketplace_listings ADD COLUMN town_tag TEXT DEFAULT 'tsu'",
      (),
    );
    // Progression v2 (schema 9)
    let _ = conn.execute(
      "ALTER TABLE users ADD COLUMN contribution_xp INTEGER DEFAULT 0",
      (),
    );
    let _ = conn.execute_batch(
      "CREATE TABLE IF NOT EXISTS earn_category_day (
        handle TEXT NOT NULL,
        day TEXT NOT NULL,
        category TEXT NOT NULL,
        count INTEGER DEFAULT 0,
        PRIMARY KEY (handle, day, category)
      );
      CREATE INDEX IF NOT EXISTS idx_earn_cat_day ON earn_category_day(handle, day);",
    );

    // Idempotent offline replay (schema 12): remembers which local row a queued
    // action already produced, so a retried flush resumes instead of creating a
    // second post.
    let _ = conn.execute(
      "ALTER TABLE offline_queue ADD COLUMN result_ref TEXT DEFAULT ''",
      (),
    );

    conn.execute_batch(
      "
      CREATE TABLE IF NOT EXISTS community_yard_packs (
        community_id TEXT PRIMARY KEY,
        pack_active INTEGER NOT NULL DEFAULT 0,
        purchase_count INTEGER NOT NULL DEFAULT 0,
        last_activated_by TEXT,
        activated_at TEXT
      );
      ",
    )?;

    // v13 — a withdrawn/debited row can be voided when the off-chain credit is returned
    // after a failed on-chain settlement. Voided rows must not count toward the weekly
    // withdrawal cap or the cooldown.
    let _ = conn.execute("ALTER TABLE wallet_tx ADD COLUMN voided INTEGER DEFAULT 0", ());

    // v14 — double-entry ledger. `users.weix_bucks` becomes a mirror of
    // `ledger_accounts`; the journal is the source of truth. See src/ledger.rs.
    crate::ledger::Ledger::ensure_schema(conn)?;

    // v15 — a verified kind-1 note can become one feed row. The event id is the
    // dedup key. The cursor is the last created_at already written for a yard,
    // so a reconnect asks the relay for events from there forward.
    conn.execute_batch(
      "
      CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_nostr_event_id
        ON posts(nostr_event_id)
        WHERE nostr_event_id IS NOT NULL AND nostr_event_id != '';
      CREATE TABLE IF NOT EXISTS relay_feed_cursors (
        town TEXT PRIMARY KEY,
        last_created_at_unix INTEGER NOT NULL DEFAULT 0
      );
      ",
    )?;

    conn.execute_batch(
      "
      CREATE TABLE IF NOT EXISTS nft_mints (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_handle TEXT NOT NULL,
        mint_address TEXT NOT NULL,
        metadata_address TEXT,
        item_type TEXT NOT NULL,
        item_ref TEXT,
        title TEXT NOT NULL,
        tx_signature TEXT NOT NULL,
        metadata_uri TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_payment_tx
        ON marketplace_listings(payment_tx)
        WHERE payment_tx IS NOT NULL AND payment_tx != '';
      ",
    )?;
    Ok(())
  }

  fn initialize(&self) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute_batch(
      "
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        handle TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        bio TEXT DEFAULT '',
        avatar_url TEXT DEFAULT '',
        university TEXT DEFAULT '',
        town TEXT DEFAULT 'tsu',
        followers_count INTEGER DEFAULT 0,
        following_count INTEGER DEFAULT 0,
        weix_bucks INTEGER DEFAULT 100,
        pubkey TEXT DEFAULT '',
        engagement_quality REAL DEFAULT 1.0,
        last_action_unix INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_uid TEXT,
        author_handle TEXT NOT NULL,
        content TEXT NOT NULL,
        town_tag TEXT DEFAULT 'tsu',
        channel_id TEXT DEFAULT '',
        replies_count INTEGER DEFAULT 0,
        reposts_count INTEGER DEFAULT 0,
        likes_count INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (author_handle) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY,
        community_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS community_roles (
        community_id TEXT NOT NULL,
        handle TEXT NOT NULL,
        role TEXT DEFAULT 'Student',
        created_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (community_id, handle)
      );

      CREATE TABLE IF NOT EXISTS marketplace_listings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seller_handle TEXT NOT NULL,
        item_type TEXT NOT NULL,
        item_ref TEXT,
        price INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        is_nft BOOLEAN DEFAULT 0,
        sold_to TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS replies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reply_uid TEXT,
        post_id INTEGER NOT NULL,
        author_handle TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (post_id) REFERENCES posts(id),
        FOREIGN KEY (author_handle) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS likes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_handle TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(post_id, user_handle),
        FOREIGN KEY (post_id) REFERENCES posts(id)
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_handle TEXT NOT NULL,
        notification_type TEXT NOT NULL,
        from_handle TEXT NOT NULL,
        message TEXT NOT NULL,
        unread INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (user_handle) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS wallet_tx (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_handle TEXT NOT NULL,
        tx_type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        description TEXT DEFAULT '',
        balance_after INTEGER NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        -- 1 when the credits behind this row were returned after a failed on-chain
        -- settlement. Voided rows stay for audit but must not count toward the weekly
        -- withdrawal cap or the cooldown.
        voided INTEGER DEFAULT 0,
        FOREIGN KEY (user_handle) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS follows (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        follower_handle TEXT NOT NULL,
        followed_handle TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(follower_handle, followed_handle)
      );

      CREATE TABLE IF NOT EXISTS blobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hash TEXT UNIQUE NOT NULL,
        cid TEXT,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        uploader_handle TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (uploader_handle) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS relay_connections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        url TEXT UNIQUE NOT NULL,
        name TEXT DEFAULT '',
        town TEXT DEFAULT '',
        status TEXT DEFAULT 'disconnected',
        connected_at TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS relay_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT UNIQUE NOT NULL,
        relay_url TEXT NOT NULL,
        kind INTEGER NOT NULL,
        pubkey TEXT NOT NULL,
        content TEXT NOT NULL,
        tags TEXT DEFAULT '[]',
        created_at_unix INTEGER NOT NULL,
        first_seen TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_relay_events_kind ON relay_events(kind);
      CREATE INDEX IF NOT EXISTS idx_relay_events_pubkey ON relay_events(pubkey);
      CREATE INDEX IF NOT EXISTS idx_relay_events_relay ON relay_events(relay_url);

      CREATE TABLE IF NOT EXISTS nostr_signed_events (
        event_id TEXT PRIMARY KEY,
        event_json TEXT NOT NULL,
        stored_at TEXT DEFAULT (datetime('now'))
      );

      -- Durable Nostr outbox. Rows are inserted at sign time (before any relay
      -- is contacted) and removed only once a relay acknowledges the event, so
      -- a crash, a relay outage, or an offline post still publishes later.
      CREATE TABLE IF NOT EXISTS nostr_outbox (
        event_id TEXT PRIMARY KEY,
        local_post_id INTEGER NOT NULL UNIQUE,
        author_handle TEXT NOT NULL,
        event_json TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_error TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_nostr_outbox_due
        ON nostr_outbox(author_handle, state, next_attempt_at);

      CREATE TABLE IF NOT EXISTS blob_pins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hash TEXT NOT NULL,
        pinned_by TEXT NOT NULL,
        access_count INTEGER DEFAULT 0,
        last_accessed TEXT DEFAULT (datetime('now')),
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(hash, pinned_by)
      );

      CREATE INDEX IF NOT EXISTS idx_blob_pins_hash ON blob_pins(hash);
      CREATE INDEX IF NOT EXISTS idx_blob_pins_pinned_by ON blob_pins(pinned_by);

      CREATE TABLE IF NOT EXISTS pin_serves (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hash TEXT NOT NULL,
        served_by TEXT NOT NULL,
        served_to TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_pin_serves_hash ON pin_serves(hash);
      CREATE INDEX IF NOT EXISTS idx_pin_serves_served_by ON pin_serves(served_by);

      CREATE TABLE IF NOT EXISTS offline_cache (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hash TEXT NOT NULL,
        cached_by TEXT NOT NULL,
        content_type TEXT DEFAULT 'blob',
        source TEXT DEFAULT 'followed',
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(hash, cached_by)
      );

      CREATE INDEX IF NOT EXISTS idx_offline_cache_hash ON offline_cache(hash);
      CREATE INDEX IF NOT EXISTS idx_offline_cache_cached_by ON offline_cache(cached_by);

      CREATE TABLE IF NOT EXISTS offline_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action_type TEXT NOT NULL,
        payload TEXT NOT NULL,
        author_handle TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        synced INTEGER DEFAULT 0,
        result_ref TEXT DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_offline_queue_author ON offline_queue(author_handle);
      CREATE INDEX IF NOT EXISTS idx_offline_queue_synced ON offline_queue(synced);

      CREATE TABLE IF NOT EXISTS hosted_post_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_uid TEXT NOT NULL UNIQUE,
        local_post_id INTEGER NOT NULL UNIQUE,
        author_handle TEXT NOT NULL,
        author_pubkey TEXT NOT NULL,
        payload TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_error TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_hosted_outbox_due
        ON hosted_post_outbox(author_pubkey, state, next_attempt_at);

      CREATE TABLE IF NOT EXISTS hosted_posts (
        local_id INTEGER PRIMARY KEY CHECK(local_id < 0),
        post_uid TEXT NOT NULL UNIQUE,
        remote_id TEXT NOT NULL UNIQUE,
        author_handle TEXT NOT NULL,
        author_pubkey TEXT NOT NULL,
        content TEXT NOT NULL,
        town_tag TEXT NOT NULL,
        channel_id TEXT NOT NULL DEFAULT '',
        media_blobs TEXT NOT NULL DEFAULT '[]',
        likes_count INTEGER NOT NULL DEFAULT 0,
        replies_count INTEGER NOT NULL DEFAULT 0,
        reposts_count INTEGER NOT NULL DEFAULT 0,
        liked INTEGER NOT NULL DEFAULT 0,
        reposted INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        last_pulled_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_hosted_posts_town_time
        ON hosted_posts(town_tag, created_at DESC);

      CREATE TABLE IF NOT EXISTS hosted_post_bindings (
        post_uid TEXT PRIMARY KEY,
        local_post_id INTEGER NOT NULL UNIQUE,
        remote_id TEXT NOT NULL UNIQUE
      );

      CREATE TABLE IF NOT EXISTS hosted_social_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action_uid TEXT NOT NULL UNIQUE,
        actor_pubkey TEXT NOT NULL,
        action_type TEXT NOT NULL,
        post_uid TEXT,
        target_handle TEXT,
        target_pubkey TEXT,
        desired_state INTEGER,
        reply_uid TEXT,
        content TEXT,
        base_revision INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_error TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_hosted_social_outbox_due
        ON hosted_social_outbox(actor_pubkey, state, next_attempt_at);

      CREATE TABLE IF NOT EXISTS hosted_following (
        follower_pubkey TEXT NOT NULL,
        target_pubkey TEXT NOT NULL,
        target_handle TEXT NOT NULL DEFAULT '',
        desired_state INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (follower_pubkey, target_pubkey)
      );

      CREATE TABLE IF NOT EXISTS hosted_social_state (
        post_uid TEXT NOT NULL,
        actor_pubkey TEXT NOT NULL,
        liked INTEGER NOT NULL DEFAULT 0,
        reposted INTEGER NOT NULL DEFAULT 0,
        likes_count INTEGER NOT NULL DEFAULT 0,
        replies_count INTEGER NOT NULL DEFAULT 0,
        reposts_count INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (post_uid, actor_pubkey)
      );

      CREATE TABLE IF NOT EXISTS hosted_notifications (
        notification_uid TEXT PRIMARY KEY,
        recipient_pubkey TEXT NOT NULL,
        actor_pubkey TEXT NOT NULL,
        actor_handle TEXT NOT NULL,
        kind TEXT NOT NULL,
        post_uid TEXT,
        reply_uid TEXT,
        message TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        read_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_hosted_notifications_recipient
        ON hosted_notifications(recipient_pubkey, created_at DESC);

      CREATE TABLE IF NOT EXISTS hosted_replies (
        reply_uid TEXT PRIMARY KEY,
        post_uid TEXT NOT NULL,
        author_handle TEXT NOT NULL,
        author_pubkey TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        pending INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_hosted_replies_post
        ON hosted_replies(post_uid, created_at ASC);

      CREATE TABLE IF NOT EXISTS device_sync_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT NOT NULL,
        sync_type TEXT NOT NULL,
        items_count INTEGER DEFAULT 0,
        duration_ms INTEGER DEFAULT 0,
        success INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_device_sync_log_device ON device_sync_log(device_id);
      CREATE INDEX IF NOT EXISTS idx_device_sync_log_type ON device_sync_log(sync_type);

      -- Relay consensus tracking for cache poisoning prevention
      CREATE TABLE IF NOT EXISTS relay_consensus (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL,
        relay_url TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        first_seen TEXT DEFAULT (datetime('now')),
        UNIQUE(event_id, relay_url)
      );

      CREATE INDEX IF NOT EXISTS idx_relay_consensus_event ON relay_consensus(event_id);
      CREATE INDEX IF NOT EXISTS idx_relay_consensus_relay ON relay_consensus(relay_url);

      -- Malicious Intent Detection Framework (MIDF) scores
      CREATE TABLE IF NOT EXISTS malicious_intent_scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        handle TEXT NOT NULL UNIQUE,
        overall_score REAL DEFAULT 0.0,
        follower_velocity REAL DEFAULT 0.0,
        network_centrality REAL DEFAULT 0.0,
        content_similarity REAL DEFAULT 0.0,
        temporal_pattern REAL DEFAULT 0.0,
        self_interaction REAL DEFAULT 0.0,
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (handle) REFERENCES users(handle)
      );

      CREATE INDEX IF NOT EXISTS idx_malicious_intent_handle ON malicious_intent_scores(handle);

      CREATE TABLE IF NOT EXISTS karma_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        handle TEXT NOT NULL,
        yard TEXT DEFAULT '',
        post_delta INTEGER DEFAULT 0,
        comment_delta INTEGER DEFAULT 0,
        reason TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (handle) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS yard_memberships (
        community_id TEXT NOT NULL,
        handle TEXT NOT NULL,
        joined_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (community_id, handle)
      );

      CREATE TABLE IF NOT EXISTS community_yard_packs (
        community_id TEXT PRIMARY KEY,
        pack_active INTEGER NOT NULL DEFAULT 0,
        purchase_count INTEGER NOT NULL DEFAULT 0,
        last_activated_by TEXT,
        activated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS yard_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        community_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        location TEXT DEFAULT '',
        starts_at TEXT NOT NULL,
        ends_at TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (created_by) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS yard_event_rsvps (
        event_id INTEGER NOT NULL,
        handle TEXT NOT NULL,
        status TEXT DEFAULT 'going',
        created_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (event_id, handle),
        FOREIGN KEY (event_id) REFERENCES yard_events(id),
        FOREIGN KEY (handle) REFERENCES users(handle)
      );

      CREATE INDEX IF NOT EXISTS idx_yard_events_community ON yard_events(community_id, starts_at);

      CREATE TABLE IF NOT EXISTS wall_posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wall_owner_handle TEXT NOT NULL,
        author_handle TEXT NOT NULL,
        content TEXT NOT NULL,
        approved INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (wall_owner_handle) REFERENCES users(handle),
        FOREIGN KEY (author_handle) REFERENCES users(handle)
      );

      CREATE TABLE IF NOT EXISTS reposts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_handle TEXT NOT NULL,
        post_id INTEGER NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(user_handle, post_id),
        FOREIGN KEY (user_handle) REFERENCES users(handle),
        FOREIGN KEY (post_id) REFERENCES posts(id)
      );

      CREATE TABLE IF NOT EXISTS economy_appeals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        handle TEXT NOT NULL,
        appeal_type TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (handle) REFERENCES users(handle)
      );

      CREATE INDEX IF NOT EXISTS idx_economy_appeals_handle ON economy_appeals(handle);
      "
    )?;

    // ProjectConnectBKSPC tables (idempotent)
    crate::connect::ensure_schema(&conn)?;
    // Fashion/digital escrow + listing org columns
    crate::escrow::ensure_schema(&conn)?;
    // Yard event capacity / tickets / check-in
    crate::events_ticketing::ensure_schema(&conn)?;
    crate::club_activities::ensure_schema(&conn)?;
    crate::studio::ensure_schema(&conn)?;
    // Full HBCU directory (103 public+private) — DB-backed yards
    Self::ensure_hbcus_schema(&conn)?;

    let version = Self::schema_version(&conn)?;
    if version < SCHEMA_VERSION {
      Self::run_migrations(&conn)?;
      crate::escrow::ensure_schema(&conn)?;
      crate::events_ticketing::ensure_schema(&conn)?;
      crate::club_activities::ensure_schema(&conn)?;
      crate::studio::ensure_schema(&conn)?;
      Self::ensure_hbcus_schema(&conn)?;
      Self::set_schema_version(&conn, SCHEMA_VERSION)?;
    }

    // Carry any pre-ledger balances into the journal as opening entries. Runs once: the
    // backfill is a no-op when the journal already has entries.
    let _ = crate::ledger::Ledger::backfill_from_legacy(&conn);

    // Catalog seed is heavy (100+ upserts). Skip when already full so cold/warm
    // MSI boot does not block the window on every launch. Re-seed only if empty
    // or short (schema bump / partial install).
    let hbcu_n: i64 = conn
      .query_row("SELECT COUNT(*) FROM hbcus", (), |r| r.get(0))
      .unwrap_or(0);
    let expected = crate::hbcu_catalog_seed::HBCU_SEED.len() as i64;
    if hbcu_n < expected {
      Self::seed_hbcus_catalog(&conn)?;
    }
    // Backfill memberships from users.town → yard_memberships
    Self::backfill_yard_memberships_from_users(&conn)?;

    // Notes already stored before this schema still belong in the feed.
    let _ = Self::materialize_stored_kind1(&conn);

    Ok(())
  }

  fn ensure_hbcus_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(
      "
      CREATE TABLE IF NOT EXISTS hbcus (
        id TEXT PRIMARY KEY,
        school TEXT NOT NULL,
        short_name TEXT NOT NULL,
        city TEXT NOT NULL,
        state TEXT NOT NULL,
        founded INTEGER NOT NULL DEFAULT 0,
        control TEXT NOT NULL DEFAULT 'public',
        yard_label TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_hbcus_state ON hbcus(state);
      CREATE INDEX IF NOT EXISTS idx_hbcus_control ON hbcus(control);
      CREATE INDEX IF NOT EXISTS idx_hbcus_school ON hbcus(school);
      CREATE INDEX IF NOT EXISTS idx_posts_town_tag ON posts(town_tag);
      CREATE INDEX IF NOT EXISTS idx_yard_memberships_handle ON yard_memberships(handle);
      ",
    )?;
    Ok(())
  }

  /// Upsert all catalog rows from `hbcu_catalog_seed` (source: frontend catalog).
  fn seed_hbcus_catalog(conn: &Connection) -> Result<()> {
    let mut stmt = conn.prepare(
      "INSERT INTO hbcus (id, school, short_name, city, state, founded, control, yard_label)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(id) DO UPDATE SET
         school = excluded.school,
         short_name = excluded.short_name,
         city = excluded.city,
         state = excluded.state,
         founded = excluded.founded,
         control = excluded.control,
         yard_label = excluded.yard_label",
    )?;
    for h in crate::hbcu_catalog_seed::HBCU_SEED {
      stmt.execute(params![
        h.id,
        h.school,
        h.short_name,
        h.city,
        h.state,
        h.founded,
        h.control,
        h.yard_label,
      ])?;
    }
    Ok(())
  }

  /// Ensure every user's home town is a yard membership row.
  fn backfill_yard_memberships_from_users(conn: &Connection) -> Result<()> {
    conn.execute(
      "INSERT OR IGNORE INTO yard_memberships (community_id, handle)
       SELECT lower(trim(town)), handle FROM users
       WHERE town IS NOT NULL AND length(trim(town)) > 0
         AND EXISTS (SELECT 1 FROM hbcus WHERE id = lower(trim(users.town)))",
      (),
    )?;
    Ok(())
  }

  /// Deterministic Tailwind gradient for a yard id (matches frontend hash palette).
  fn yard_gradient_for_id(id: &str) -> String {
    const PALETTE: &[&str] = &[
      "from-blue-600 to-blue-800",
      "from-red-600 to-red-800",
      "from-green-600 to-green-800",
      "from-orange-500 to-orange-700",
      "from-purple-600 to-purple-800",
      "from-teal-600 to-cyan-800",
      "from-rose-600 to-rose-800",
      "from-amber-600 to-amber-800",
      "from-indigo-600 to-indigo-800",
      "from-emerald-600 to-emerald-800",
    ];
    let mut h: u32 = 0;
    for b in id.bytes() {
      h = h.wrapping_mul(31).wrapping_add(u32::from(b));
    }
    PALETTE[(h as usize) % PALETTE.len()].to_string()
  }

  fn featured_gradient(id: &str) -> Option<&'static str> {
    match id {
      "tsu" => Some("from-blue-600 to-blue-800"),
      "howard" => Some("from-red-600 to-red-800"),
      "spelman" => Some("from-green-600 to-green-800"),
      "famu" => Some("from-orange-500 to-orange-700"),
      "morehouse" => Some("from-purple-600 to-purple-800"),
      "meharry" => Some("from-teal-600 to-cyan-800"),
      "ncat" => Some("from-blue-700 to-amber-500"),
      "hampton" => Some("from-blue-800 to-slate-400"),
      "tuskegee" => Some("from-amber-600 to-red-800"),
      "jsu" => Some("from-blue-700 to-blue-950"),
      "grambling" => Some("from-zinc-900 to-amber-600"),
      "pvamu" => Some("from-purple-700 to-amber-500"),
      _ => None,
    }
  }

  fn seed(&self) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM users", (), |r| r.get(0))?;
    if count > 0 {
      return Ok(());
    }

    conn.execute_batch(
      "
      INSERT INTO users (handle, display_name, bio, university, town, followers_count, following_count, weix_bucks, pubkey)
      VALUES
        ('demo_user', 'Demo User', 'Welcome to BlkSpace!', 'Tennessee State University', 'tsu', 245, 89, 1250, '1111111111111111111111111111111111111111111111111111111111111111'),
        ('jane_doe', 'Jane Doe', 'HBCU grad | Tech | Culture', 'Howard University', 'howard', 342, 156, 890, 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890'),
        ('campus_king', 'Campus King', 'Content creator & vibe curator', 'Florida A&M University', 'famu', 1287, 324, 2340, '2222222222222222222222222222222222222222222222222222222222222222'),
        ('hbcustudent', 'HBCU Student', 'Future engineer. Building the future.', 'Spelman College', 'spelman', 891, 203, 1560, '3333333333333333333333333333333333333333333333333333333333333333'),
        ('alumnus_01', 'Alumnus 01', 'Class of 2020. Still reppin the yard.', 'Morehouse College', 'morehouse', 563, 112, 980, '4444444444444444444444444444444444444444444444444444444444444444');

      INSERT INTO posts (author_handle, content, town_tag, channel_id, replies_count, reposts_count, likes_count, created_at)
      VALUES
        ('demo_user', 'Just stepped on the yard for the first time. This place is incredible! 🏆', 'tsu', 'general', 12, 5, 47, '2026-06-14T09:00:00'),
        ('jane_doe', 'Hot take: the best HBCU homecoming is... (drop yours below) 👇', 'howard', 'general', 34, 18, 89, '2026-06-14T10:30:00'),
        ('campus_king', 'New mix just dropped. Link in bio. Who''s bumping this at the next tailgate? 🎧', 'famu', 'music', 8, 23, 156, '2026-06-14T11:15:00'),
        ('hbcustudent', 'Study group in the library at 4. Bring your laptops and your focus. 📚', 'spelman', 'study', 19, 4, 34, '2026-06-14T12:00:00'),
        ('alumnus_01', '20 years later and I still get chills walking across this campus. Once a tiger, always a tiger. 🐯', 'morehouse', 'general', 7, 12, 67, '2026-06-14T13:45:00'),
        ('demo_user', 'Who else is going to the career fair tomorrow? Let''s link up!', 'tsu', 'events', 5, 2, 23, '2026-06-14T14:30:00');

      INSERT INTO replies (post_id, author_handle, content, created_at)
      VALUES
        (1, 'jane_doe', 'Welcome! You''re gonna love it here 🔥', '2026-06-14T09:15:00'),
        (1, 'campus_king', 'Ayyy what''s good! Welcome to the yard!', '2026-06-14T09:20:00'),
        (2, 'hbcustudent', 'FAMU homecoming is unmatched and it''s not close', '2026-06-14T11:00:00');

      INSERT INTO notifications (user_handle, notification_type, from_handle, message)
      VALUES
        ('demo_user', 'like', 'jane_doe', 'liked your post'),
        ('demo_user', 'reply', 'campus_king', 'replied to your post'),
        ('demo_user', 'follow', 'hbcustudent', 'followed you');

      INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
      VALUES
        ('demo_user', 'earn', 50, 'Viral post reward', 1250),
        ('demo_user', 'spend', -25, 'Tip to @jane_doe', 1200),
        ('demo_user', 'earn', 100, 'Relay uptime bonus', 1225);
      "
    )?;
    Ok(())
  }

  /// Ensure demo handles have stable pubkeys + Jane's NIP-65 list for profile UI (idempotent).
  fn backfill_demo_pubkeys(&self) -> Result<()> {
    const DEMO_PUBKEYS: &[(&str, &str)] = &[
      (
        "demo_user",
        "1111111111111111111111111111111111111111111111111111111111111111",
      ),
      (
        "jane_doe",
        "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
      ),
      (
        "campus_king",
        "2222222222222222222222222222222222222222222222222222222222222222",
      ),
      (
        "hbcustudent",
        "3333333333333333333333333333333333333333333333333333333333333333",
      ),
      (
        "alumnus_01",
        "4444444444444444444444444444444444444444444444444444444444444444",
      ),
    ];

    let conn = self.conn.lock().unwrap();
    for (handle, pubkey) in DEMO_PUBKEYS {
      conn.execute(
        "UPDATE users SET pubkey = ?1 WHERE handle = ?2 AND (pubkey IS NULL OR pubkey = '')",
        params![pubkey, handle],
      )?;
    }

    let jane_pubkey = DEMO_PUBKEYS[1].1;
    let tags = r#"[["r","wss://relay.snort.social"],["r","wss://nos.lol","read"]]"#;
    let now = chrono::Utc::now().timestamp();
    conn.execute(
      "INSERT OR IGNORE INTO relay_events (event_id, relay_url, kind, pubkey, content, tags, created_at_unix) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
      params![
        "seed_jane_nip65",
        "seed",
        10002,
        jane_pubkey,
        "",
        tags,
        now
      ],
    )?;
    Ok(())
  }

  pub fn get_user(&self, handle: &str) -> Result<Option<User>, SqlError> {
    let conn = self.conn.lock().unwrap();
    let sql = format!("{USER_SELECT} WHERE handle = ?1");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query(params![handle])?;
    match rows.next()? {
      Some(row) => Ok(Some(map_user_row(&row)?)),
      None => Ok(None),
    }
  }

  pub fn list_users(&self) -> Result<Vec<User>> {
    let conn = self.conn.lock().unwrap();
    let sql = format!("{USER_SELECT} ORDER BY followers_count DESC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map((), map_user_row)?;
    let mut users = Vec::new();
    for row in rows {
      users.push(row?);
    }
    Ok(users)
  }

  pub fn search_users(&self, query: &str, limit: i64) -> Result<Vec<User>> {
    let conn = self.conn.lock().unwrap();
    let pattern = format!("%{}%", query.to_lowercase());
    let sql = format!(
      "{USER_SELECT}
       WHERE lower(handle) LIKE ?1
          OR lower(display_name) LIKE ?1
          OR lower(bio) LIKE ?1
          OR lower(university) LIKE ?1
       ORDER BY followers_count DESC
       LIMIT ?2"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![pattern, limit], map_user_row)?;
    let mut users = Vec::new();
    for row in rows {
      users.push(row?);
    }
    Ok(users)
  }

  pub fn search_posts(
    &self,
    query: &str,
    limit: i64,
    current_user: Option<&str>,
  ) -> Result<Vec<Post>> {
    let pattern = format!("%{}%", query.to_lowercase());
    let sql = "SELECT p.id, p.author_handle, u.display_name, u.avatar_url, p.content, p.town_tag, p.channel_id,
              p.replies_count, p.reposts_count, p.likes_count,
              CASE WHEN l.id IS NOT NULL THEN 1 ELSE 0 END as liked,
              p.media_blobs, COALESCE(p.nostr_event_id, ''), COALESCE(p.relay_url, ''), p.created_at
       FROM posts p
       JOIN users u ON u.handle = p.author_handle
       LEFT JOIN likes l ON l.post_id = p.id AND l.user_handle = ?2
       WHERE lower(p.content) LIKE ?1
          OR lower(p.author_handle) LIKE ?1
          OR lower(u.display_name) LIKE ?1
          OR lower(p.town_tag) LIKE ?1
       ORDER BY p.created_at DESC
       LIMIT ?3";

    fn parse_media_blobs(json: &str) -> Vec<String> {
      serde_json::from_str(json).unwrap_or_default()
    }

    let mut posts = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare(sql)?;
      let rows = stmt.query_map(
      params![pattern, current_user.unwrap_or(""), limit],
      |row| {
        Ok(Post {
          id: row.get(0)?,
          author_handle: row.get(1)?,
          author_display_name: row.get(2)?,
          author_avatar_url: row.get(3)?,
          content: row.get(4)?,
          town_tag: row.get(5)?,
          channel_id: row.get(6).unwrap_or_default(),
          replies_count: row.get(7)?,
          reposts_count: row.get(8)?,
          likes_count: row.get(9)?,
          liked: row.get::<_, i64>(10)? != 0,
          reposted: false,
          media_blobs: parse_media_blobs(&row.get::<_, String>(11).unwrap_or_default()),
          nostr_event_id: row.get::<_, String>(12).unwrap_or_default(),
          relay_url: row.get::<_, String>(13).unwrap_or_default(),
          created_at: row.get(14)?,
          engagement_quality: 1.0,
          malicious_score: 0.0,
          risk_level: "low".to_string(),
          sync_source: "local".to_string(),
        })
      },
    )?;
      let mut posts = Vec::new();
      for row in rows {
        posts.push(row?);
      }
      posts
    };
    self.enrich_posts_security(&mut posts);
    Ok(posts)
  }

  pub fn search_communities(&self, query: &str) -> Vec<Community> {
    let q = query.to_lowercase();
    if q.is_empty() {
      return self.get_communities();
    }
    self
      .get_communities()
      .into_iter()
      .filter(|c| {
        c.id.to_lowercase().contains(&q)
          || c.name.to_lowercase().contains(&q)
          || c.school.to_lowercase().contains(&q)
          || c.location.to_lowercase().contains(&q)
          || c.description.to_lowercase().contains(&q)
      })
      .collect()
  }

  pub fn create_user(&self, handle: &str, display_name: &str, pubkey: &str) -> Result<User> {
    let conn = self.conn.lock().unwrap();
    let tx = conn.unchecked_transaction()?;
    tx.execute(
      "INSERT INTO users (handle, display_name, pubkey) VALUES (?1, ?2, ?3)",
      params![handle, display_name, pubkey],
    )?;
    let id = tx.last_insert_rowid();
    // The schema default is the starter balance. It has to be a journal entry
    // or later spends see a column the ledger does not have.
    let balance: i64 = tx.query_row(
      "SELECT COALESCE(weix_bucks, 0) FROM users WHERE handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    if balance != 0 {
      crate::ledger::Ledger::post_tx(
        &tx,
        "opening",
        "starting balance",
        &format!("opening:user:{handle}"),
        &[
          crate::ledger::Posting {
            account: crate::ledger::account_of(handle),
            amount: balance,
          },
          crate::ledger::Posting {
            account: crate::ledger::SYSTEM_FAUCET.to_string(),
            amount: -balance,
          },
        ],
      )?;
    }
    tx.commit()?;
    Ok(User {
      id,
      handle: handle.to_string(),
      display_name: display_name.to_string(),
      bio: String::new(),
      avatar_url: String::new(),
      university: String::new(),
      town: "tsu".to_string(),
      followers_count: 0,
      following_count: 0,
      weix_bucks: balance,
      pubkey: pubkey.to_string(),
      engagement_quality: 1.0,
      theme_id: 0,
      music_hash: String::new(),
      node_role: String::new(),
      created_at: chrono::Utc::now().to_rfc3339(),
      post_karma: 0,
      comment_karma: 0,
      pro_profile_json: "{}".to_string(),
      profile_layout_json: "{}".to_string(),
      top_friends_json: "[]".to_string(),
    })
  }

  pub fn set_user_pubkey(&self, handle: &str, pubkey: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET pubkey = ?1 WHERE handle = ?2",
      params![pubkey, handle],
    )?;
    Ok(())
  }

  pub fn get_user_by_pubkey(&self, pubkey: &str) -> Result<Option<User>> {
    let conn = self.conn.lock().unwrap();
    let sql = format!("{USER_SELECT} WHERE pubkey = ?1");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query(params![pubkey])?;
    match rows.next()? {
      Some(row) => Ok(Some(map_user_row(&row)?)),
      None => Ok(None),
    }
  }

  fn risk_level_from_score(score: f64) -> String {
    if score > 0.7 {
      "high".to_string()
    } else if score > 0.4 {
      "medium".to_string()
    } else {
      "low".to_string()
    }
  }

  /// Attach engagement quality + MIDF scores for feed security ranking.
  pub fn enrich_post_security(&self, post: &mut Post) {
    let conn = self.conn.lock().unwrap();
    let eq: f64 = conn
      .query_row(
        "SELECT engagement_quality FROM users WHERE handle = ?1",
        params![post.author_handle],
        |r| r.get(0),
      )
      .unwrap_or(1.0);
    post.engagement_quality = eq;

    let mal: f64 = conn
      .query_row(
        "SELECT overall_score FROM malicious_intent_scores WHERE handle = ?1",
        params![post.author_handle],
        |r| r.get(0),
      )
      .unwrap_or(0.0);
    post.malicious_score = mal;
    post.risk_level = Self::risk_level_from_score(mal);
  }

  pub fn enrich_posts_security(&self, posts: &mut [Post]) {
    for post in posts.iter_mut() {
      self.enrich_post_security(post);
    }
  }

  pub fn update_user(&self, handle: &str, display_name: &str, bio: &str, town: &str) -> Result<()> {
    let town = town.trim().to_lowercase();
    if !town.is_empty() {
      validate_town(&town).map_err(|e| {
        crate::sqlite::Error::InvalidParameterName(e.to_string())
      })?;
      // Allow known catalog yards; unknown ids still allowed for forward-compat
      // but preferred path is catalog id.
    }
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET display_name = ?1, bio = ?2, town = ?3 WHERE handle = ?4",
      params![display_name, bio, town, handle],
    )?;
    if !town.is_empty() {
      let _ = conn.execute(
        "INSERT OR IGNORE INTO yard_memberships (community_id, handle) VALUES (?1, ?2)",
        params![town, handle],
      );
    }
    Ok(())
  }

  pub fn update_profile_customization(
    &self,
    handle: &str,
    theme_id: i64,
    music_hash: &str,
  ) -> Result<User> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET theme_id = ?1, music_hash = ?2 WHERE handle = ?3",
      params![theme_id, music_hash, handle],
    )?;
    drop(conn);
    self.get_user(handle)?.ok_or_else(|| crate::sqlite::Error::QueryReturnedNoRows)
  }

  pub fn store_nostr_event_json(&self, event_id: &str, event_json: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO nostr_signed_events (event_id, event_json) VALUES (?1, ?2)
       ON CONFLICT(event_id) DO UPDATE SET event_json = excluded.event_json, stored_at = datetime('now')",
      params![event_id, event_json],
    )?;
    Ok(())
  }

  pub fn get_nostr_event_json(&self, event_id: &str) -> Result<Option<String>> {
    let conn = self.conn.lock().unwrap();
    let result = conn.query_row(
      "SELECT event_json FROM nostr_signed_events WHERE event_id = ?1",
      params![event_id],
      |row| row.get::<_, String>(0),
    );
    match result {
      Ok(json) => Ok(Some(json)),
      Err(crate::sqlite::Error::QueryReturnedNoRows) => Ok(None),
      Err(e) => Err(e),
    }
  }

  pub fn list_posts(
    &self,
    town: Option<&str>,
    current_user: Option<&str>,
    limit: Option<i64>,
    before_id: Option<i64>,
  ) -> Result<PaginatedPosts> {
    let has_town = town.is_some();
    let page_limit = limit.unwrap_or(DEFAULT_POST_PAGE_SIZE);
    let fetch_limit = if limit.is_some() {
      page_limit + 1
    } else {
      i64::MAX
    };

    let mut sql = if has_town {
      "SELECT p.id, p.author_handle, u.display_name, u.avatar_url, p.content, p.town_tag, p.channel_id,
              p.replies_count, p.reposts_count, p.likes_count,
              CASE WHEN l.id IS NOT NULL THEN 1 ELSE 0 END as liked,
              p.media_blobs, COALESCE(p.nostr_event_id, ''), COALESCE(p.relay_url, ''), p.created_at
       FROM posts p
       JOIN users u ON u.handle = p.author_handle
       LEFT JOIN likes l ON l.post_id = p.id AND l.user_handle = ?2
       WHERE p.town_tag = ?1"
        .to_string()
    } else {
      "SELECT p.id, p.author_handle, u.display_name, u.avatar_url, p.content, p.town_tag, p.channel_id,
              p.replies_count, p.reposts_count, p.likes_count,
              CASE WHEN l.id IS NOT NULL THEN 1 ELSE 0 END as liked,
              p.media_blobs, COALESCE(p.nostr_event_id, ''), COALESCE(p.relay_url, ''), p.created_at
       FROM posts p
       JOIN users u ON u.handle = p.author_handle
       LEFT JOIN likes l ON l.post_id = p.id AND l.user_handle = ?1
       WHERE 1=1"
        .to_string()
    };

    if before_id.is_some() {
      sql.push_str(" AND p.id < ?");
    }
    sql.push_str(" ORDER BY p.created_at DESC");
    if limit.is_some() {
      sql.push_str(" LIMIT ?");
    }

    fn parse_media_blobs(json: &str) -> Vec<String> {
      serde_json::from_str(json).unwrap_or_default()
    }

    fn map_post_row(row: &Row) -> Result<Post> {
      Ok(Post {
        id: row.get(0)?,
        author_handle: row.get(1)?,
        author_display_name: row.get(2)?,
        author_avatar_url: row.get(3)?,
        content: row.get(4)?,
        town_tag: row.get(5)?,
        channel_id: row.get(6).unwrap_or_default(),
        replies_count: row.get(7)?,
        reposts_count: row.get(8)?,
        likes_count: row.get(9)?,
        liked: row.get::<_, i64>(10)? != 0,
        reposted: false,
        media_blobs: parse_media_blobs(&row.get::<_, String>(11).unwrap_or_default()),
        nostr_event_id: row.get::<_, String>(12).unwrap_or_default(),
        relay_url: row.get::<_, String>(13).unwrap_or_default(),
        created_at: row.get(14)?,
        engagement_quality: 1.0,
        malicious_score: 0.0,
        risk_level: "low".to_string(),
          sync_source: "local".to_string(),
      })
    }

    let mut posts = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare(&sql)?;
      let row_map: Box<dyn Iterator<Item = Result<Post>>> = if has_town {
        if let (Some(cursor), Some(lim)) = (before_id, limit) {
          Box::new(stmt.query_map(
            params![town.unwrap_or("tsu"), current_user.unwrap_or(""), cursor, fetch_limit],
            map_post_row,
          )?)
        } else if let Some(lim) = limit {
          Box::new(stmt.query_map(
            params![town.unwrap_or("tsu"), current_user.unwrap_or(""), fetch_limit],
            map_post_row,
          )?)
        } else if let Some(cursor) = before_id {
          Box::new(stmt.query_map(
            params![town.unwrap_or("tsu"), current_user.unwrap_or(""), cursor],
            map_post_row,
          )?)
        } else {
          Box::new(stmt.query_map(
            params![town.unwrap_or("tsu"), current_user.unwrap_or("")],
            map_post_row,
          )?)
        }
      } else if let (Some(cursor), Some(_lim)) = (before_id, limit) {
        Box::new(stmt.query_map(
          params![current_user.unwrap_or(""), cursor, fetch_limit],
          map_post_row,
        )?)
      } else if limit.is_some() {
        Box::new(stmt.query_map(
          params![current_user.unwrap_or(""), fetch_limit],
          map_post_row,
        )?)
      } else if let Some(cursor) = before_id {
        Box::new(stmt.query_map(
          params![current_user.unwrap_or(""), cursor],
          map_post_row,
        )?)
      } else {
        Box::new(stmt.query_map(params![current_user.unwrap_or("")], map_post_row)?)
      };

      let mut posts = Vec::new();
      for row in row_map {
        posts.push(row?);
      }
      posts
    };

    let has_more = limit.is_some() && posts.len() as i64 > page_limit;
    if has_more {
      posts.truncate(page_limit as usize);
    }
    self.enrich_posts_security(&mut posts);
    Ok(PaginatedPosts { posts, has_more })
  }

  pub fn get_post(&self, id: i64, current_user: Option<&str>) -> Result<Option<Post>> {
    let mut post = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare(
        "SELECT p.id, p.author_handle, u.display_name, u.avatar_url, p.content, p.town_tag, p.channel_id,
                p.replies_count, p.reposts_count, p.likes_count,
                CASE WHEN l.id IS NOT NULL THEN 1 ELSE 0 END as liked,
                p.media_blobs, COALESCE(p.nostr_event_id, ''), COALESCE(p.relay_url, ''), p.created_at
         FROM posts p
         JOIN users u ON u.handle = p.author_handle
         LEFT JOIN likes l ON l.post_id = p.id AND l.user_handle = ?2
         WHERE p.id = ?1"
      )?;
      let mut rows = stmt.query(params![id, current_user.unwrap_or("")])?;
      match rows.next()? {
        Some(row) => Some(Post {
          id: row.get(0)?,
          author_handle: row.get(1)?,
          author_display_name: row.get(2)?,
          author_avatar_url: row.get(3)?,
          content: row.get(4)?,
          town_tag: row.get(5)?,
          channel_id: row.get(6).unwrap_or_default(),
          replies_count: row.get(7)?,
          reposts_count: row.get(8)?,
          likes_count: row.get(9)?,
          liked: row.get::<_, i64>(10)? != 0,
          reposted: false,
          media_blobs: serde_json::from_str(&row.get::<_, String>(11).unwrap_or_default()).unwrap_or_default(),
          nostr_event_id: row.get::<_, String>(12).unwrap_or_default(),
          relay_url: row.get::<_, String>(13).unwrap_or_default(),
          created_at: row.get(14)?,
          engagement_quality: 1.0,
          malicious_score: 0.0,
          risk_level: "low".to_string(),
          sync_source: "local".to_string(),
        }),
        None => None,
      }
    };
    if let Some(ref mut p) = post {
      self.enrich_post_security(p);
    }
    Ok(post)
  }

  /// Sum of WB earned in the last 24 hours (earn transactions only).
  pub fn daily_wb_earned(&self, handle: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    let earned: i64 = conn.query_row(
      "SELECT COALESCE(SUM(amount), 0) FROM wallet_tx
       WHERE user_handle = ?1 AND tx_type = 'earn'
         AND created_at >= datetime('now', '-1 day')",
      params![handle],
      |r| r.get(0),
    )?;
    Ok(earned)
  }

  /// Map earn description → progression category (docs/features/wb-progression-v2.md).
  pub fn earn_category(description: &str) -> &'static str {
    let d = description.to_ascii_lowercase();
    if d.contains("connect")
      || d.contains("interest")
      || d.contains("endors")
      || d.contains("opportunit")
      || d.contains("complet")
    {
      return "connect";
    }
    if d.contains("sale")
      || d.contains("listing")
      || d.contains("marketplace")
      || d.contains("studio")
      || d.contains("tip received")
    {
      return "market";
    }
    if d.contains("yard")
      || d.contains("rsvp")
      || d.contains("event")
      || d.contains("join")
    {
      return "campus";
    }
    if d.contains("reply") || d.contains("like") || d.contains("discussion") {
      return "care";
    }
    if d.contains("post")
      || d.contains("upload")
      || d.contains("media")
      || d.contains("mix")
      || d.contains("wall")
    {
      return "create";
    }
    "other"
  }

  pub fn tier_from_xp(xp: i64) -> (i64, &'static str, i64) {
    if xp >= 1200 {
      (3, "Steward", 350)
    } else if xp >= 400 {
      (2, "Creator", 300)
    } else if xp >= 100 {
      (1, "Contributor", 250)
    } else {
      (0, "Newcomer", 200)
    }
  }

  fn category_xp_weight(category: &str) -> f64 {
    match category {
      "connect" => 1.5,
      "campus" => 1.2,
      "market" => 1.1,
      "create" | "care" => 1.0,
      _ => 0.8,
    }
  }

  /// Grant WB with progression v2: diminishing returns by category, tier daily cap, XP.
  /// Returns actual amount granted (0 if daily cap).
  pub fn grant_weix_bucks(&self, handle: &str, amount: i64, description: &str) -> Result<i64> {
    if amount <= 0 {
      return Ok(0);
    }
    let category = Self::earn_category(description);
    let conn = self.conn.lock().unwrap();

    // Category count today (UTC date)
    let day: String = conn
      .query_row("SELECT date('now')", (), |r| r.get(0))
      .unwrap_or_else(|_| "1970-01-01".into());
    let n: i64 = conn
      .query_row(
        "SELECT COALESCE(count, 0) FROM earn_category_day
         WHERE handle = ?1 AND day = ?2 AND category = ?3",
        params![handle, day, category],
        |r| r.get(0),
      )
      .unwrap_or(0);

    // Diminishing returns: base / (1 + 0.15*n)
    let mut adjusted = ((amount as f64) / (1.0 + 0.15 * (n as f64))).ceil() as i64;
    if adjusted < 1 && amount > 0 {
      adjusted = 1;
    }

    // Newcomer boost (≤14 days): create + connect
    let age_days: i64 = conn
      .query_row(
        "SELECT CAST((julianday('now') - julianday(created_at)) AS INTEGER)
         FROM users WHERE handle = ?1",
        params![handle],
        |r| r.get(0),
      )
      .unwrap_or(999);
    if age_days <= 14 && (category == "create" || category == "connect") {
      adjusted = ((adjusted as f64) * 1.25).ceil() as i64;
    }

    let xp: i64 = conn
      .query_row(
        "SELECT COALESCE(contribution_xp, 0) FROM users WHERE handle = ?1",
        params![handle],
        |r| r.get(0),
      )
      .unwrap_or(0);
    let (_tier, _label, daily_cap) = Self::tier_from_xp(xp);

    let earned_today: i64 = conn.query_row(
      "SELECT COALESCE(SUM(amount), 0) FROM wallet_tx
       WHERE user_handle = ?1 AND tx_type = 'earn'
         AND created_at >= datetime('now', '-1 day')",
      params![handle],
      |r| r.get(0),
    )?;
    let remaining = (daily_cap - earned_today).max(0);
    let grant = adjusted.min(remaining);
    if grant <= 0 {
      return Ok(0);
    }

    // XP from nominal amount (pre-cap) so farming doesn't starve XP unfairly
    let xp_gain = ((amount as f64) * Self::category_xp_weight(category)).round() as i64;
    let xp_gain = xp_gain.max(1);

    // One transaction: a crash between the balance update and the `wallet_tx` insert would
    // credit the balance without recording the earn, permanently inflating the daily-cap
    // denominator that the query above recomputes from `wallet_tx`.
    let tx = conn.unchecked_transaction()?;

    // The journal is the source of truth. Posting inside this transaction means the ledger
    // entry and the mirrored `users.weix_bucks` / `wallet_tx` rows commit or roll back
    // together, so they cannot drift.
    crate::ledger::Ledger::earn_tx(&tx, handle, grant, description, "")?;

    tx.execute(
      "UPDATE users SET weix_bucks = weix_bucks + ?1,
                        contribution_xp = COALESCE(contribution_xp, 0) + ?2
       WHERE handle = ?3",
      params![grant, xp_gain, handle],
    )?;
    tx.execute(
      "INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
       SELECT ?1, 'earn', ?2, ?3, weix_bucks FROM users WHERE handle = ?1",
      params![handle, grant, description],
    )?;
    tx.execute(
      "INSERT INTO earn_category_day (handle, day, category, count)
       VALUES (?1, ?2, ?3, 1)
       ON CONFLICT(handle, day, category) DO UPDATE SET count = count + 1",
      params![handle, day, category],
    )?;
    tx.commit()?;
    Ok(grant)
  }

  pub fn grant_karma(
    &self,
    handle: &str,
    yard: &str,
    post_delta: i64,
    comment_delta: i64,
    reason: &str,
  ) -> Result<()> {
    if post_delta == 0 && comment_delta == 0 {
      return Ok(());
    }
    if self.rewards_throttled(handle) {
      return Ok(());
    }
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET post_karma = post_karma + ?1, comment_karma = comment_karma + ?2 WHERE handle = ?3",
      params![post_delta, comment_delta, handle],
    )?;
    conn.execute(
      "INSERT INTO karma_events (handle, yard, post_delta, comment_delta, reason) VALUES (?1, ?2, ?3, ?4, ?5)",
      params![handle, yard, post_delta, comment_delta, reason],
    )?;
    Ok(())
  }

  pub fn rewards_throttled(&self, handle: &str) -> bool {
    let conn = self.conn.lock().unwrap();
    conn
      .query_row(
        "SELECT overall_score FROM malicious_intent_scores WHERE handle = ?1",
        params![handle],
        |r| r.get::<_, f64>(0),
      )
      .map(|score| score > MIDF_EARN_THROTTLE_THRESHOLD)
      .unwrap_or(false)
  }

  pub fn submit_economy_appeal(
    &self,
    handle: &str,
    appeal_type: &str,
    reason: &str,
  ) -> Result<EconomyAppeal> {
    if let Err(e) = validate_content(reason) {
      return Err(crate::sqlite::Error::InvalidParameterName(e.to_string()));
    }
    let allowed = ["earn_throttle", "withdraw_denied", "midf_score", "other"];
    if !allowed.contains(&appeal_type) {
      return Err(crate::sqlite::Error::InvalidParameterName(
        "Invalid appeal type".into(),
      ));
    }
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO economy_appeals (handle, appeal_type, reason) VALUES (?1, ?2, ?3)",
      params![handle, appeal_type, reason.trim()],
    )?;
    let id = conn.last_insert_rowid();
    Ok(EconomyAppeal {
      id,
      handle: handle.to_string(),
      appeal_type: appeal_type.to_string(),
      reason: reason.trim().to_string(),
      status: "pending".into(),
      created_at: chrono::Utc::now().to_rfc3339(),
    })
  }

  pub fn list_economy_appeals(&self, handle: &str, limit: i64) -> Result<Vec<EconomyAppeal>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, handle, appeal_type, reason, status, created_at
       FROM economy_appeals WHERE handle = ?1
       ORDER BY created_at DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![handle, limit], |row| {
      Ok(EconomyAppeal {
        id: row.get(0)?,
        handle: row.get(1)?,
        appeal_type: row.get(2)?,
        reason: row.get(3)?,
        status: row.get(4)?,
        created_at: row.get(5)?,
      })
    })?;
    let mut out = Vec::new();
    for r in rows {
      out.push(r?);
    }
    Ok(out)
  }

  pub fn throttle_rewards(&self, handle: &str, base: f64, quality: f64) -> i64 {
    let mut reward = (base * quality).round() as i64;
    if self.rewards_throttled(handle) {
      reward = 0;
    }
    reward
  }

  fn hosted_local_id(post_uid: &str) -> i64 {
    let digest = Sha256::digest(post_uid.as_bytes());
    let mut value = 0u64;
    for byte in digest.iter().take(8) {
      value = (value << 8) | u64::from(*byte);
    }
    // Keep the absolute value below JavaScript's 2^53-1 safe-integer limit.
    value &= 0x1fff_ffff_ffff_ffff;
    -((value | 1) as i64)
  }

  /// Cache hosted rows without creating local users, granting rewards, or
  /// mutating the local post table. Hosted rows use opaque negative UI ids.
  pub fn upsert_hosted_posts(&self, rows: &[CloudPostRecord]) -> Result<usize, String> {
    if rows.is_empty() {
      return Ok(0);
    }
    let conn = self.conn.lock().unwrap();
    let mut changed = 0usize;
    for row in rows {
      if row.post_uid.len() < 8
        || row.post_uid.len() > 128
        || row.remote_id.is_empty()
        || row.author_handle.is_empty()
        || row.author_handle.len() > 30
        || row.content.len() > 10_000
        || row.town_tag.len() > 100
        || row.media_blobs.len() > 10
        || row.media_blobs.iter().any(|value| !value.starts_with("https://"))
      {
        continue;
      }
      let bound: Option<i64> = conn
        .query_row(
          "SELECT local_post_id FROM hosted_post_bindings WHERE post_uid = ?1 OR remote_id = ?2",
          params![row.post_uid, row.remote_id],
          |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
      if bound.is_some() {
        let _ = conn.execute(
          "DELETE FROM hosted_posts WHERE post_uid = ?1 OR remote_id = ?2",
          params![row.post_uid, row.remote_id],
        );
        continue;
      }

      let existing: Option<(i64, i64, String, String, i64, i64, i64, i64, i64, String)> = conn
        .query_row(
          "SELECT local_id, revision, content, media_blobs, likes_count, replies_count,
                  reposts_count, liked, reposted, updated_at
             FROM hosted_posts WHERE post_uid = ?1",
          params![row.post_uid],
          |r| {
            Ok((
              r.get(0)?,
              r.get(1)?,
              r.get(2)?,
              r.get(3)?,
              r.get(4)?,
              r.get(5)?,
              r.get(6)?,
              r.get(7)?,
              r.get(8)?,
              r.get(9)?,
            ))
          },
        )
        .optional()
        .map_err(|e| e.to_string())?;
      let media_json = serde_json::to_string(&row.media_blobs).map_err(|e| e.to_string())?;
      let created_at = if row.created_at.trim().is_empty() {
        chrono::Utc::now().to_rfc3339()
      } else {
        row.created_at.clone()
      };
      let updated_at = if row.updated_at.trim().is_empty() {
        created_at.clone()
      } else {
        row.updated_at.clone()
      };
      match existing {
        Some((
          local_id,
          old_revision,
          old_content,
          old_media,
          old_likes_count,
          old_replies_count,
          old_reposts_count,
          old_liked,
          old_reposted,
          _old_updated_at,
        )) => {
          let unchanged = row.revision == old_revision
            && row.content == old_content
            && media_json == old_media
            && row.likes_count == old_likes_count
            && row.replies_count == old_replies_count
            && row.reposts_count == old_reposts_count
            && (!row.viewer_state
              || (row.liked == (old_liked != 0) && row.reposted == (old_reposted != 0)));
          if row.revision < old_revision || unchanged {
            continue;
          }
          conn.execute(
            r#"UPDATE hosted_posts
                SET remote_id = ?1, author_handle = ?2, author_pubkey = ?3,
                    content = ?4, town_tag = ?5, channel_id = ?6,
                    media_blobs = ?7, likes_count = ?8, replies_count = ?9,
                    reposts_count = ?10, created_at = ?11, updated_at = ?12,
                    revision = ?13, last_pulled_at = datetime('now')
              WHERE local_id = ?14"#,
            params![
              row.remote_id,
              row.author_handle,
              row.author_pubkey,
              row.content,
              row.town_tag,
              row.channel_id,
              media_json,
              row.likes_count,
              row.replies_count,
              row.reposts_count,
              created_at,
              updated_at,
              row.revision,
              local_id,
            ],
          )
          .map_err(|e| e.to_string())?;
          if row.viewer_state {
            conn.execute(
              "UPDATE hosted_posts SET liked = ?1, reposted = ?2 WHERE local_id = ?3",
              params![row.liked as i64, row.reposted as i64, local_id],
            )
            .map_err(|e| e.to_string())?;
          }
          changed += 1;
        }
        None => {
          let mut local_id = Self::hosted_local_id(&row.post_uid);
          let mut attempts = 0;
          while conn
            .query_row(
              "SELECT local_id FROM hosted_posts WHERE local_id = ?1",
              params![local_id],
              |r| r.get::<_, i64>(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .is_some()
          {
            local_id = if local_id == -1 { -2 } else { local_id - 1 };
            attempts += 1;
            if attempts > 8 {
              return Err("Could not allocate a hosted cache id".into());
            }
          }
          conn.execute(
            r#"INSERT INTO hosted_posts
             (local_id, post_uid, remote_id, author_handle, author_pubkey,
              content, town_tag, channel_id, media_blobs, likes_count,
              replies_count, reposts_count, liked, reposted, created_at,
              updated_at, revision)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)"#,
            params![
              local_id,
              row.post_uid,
              row.remote_id,
              row.author_handle,
              row.author_pubkey,
              row.content,
              row.town_tag,
              row.channel_id,
              media_json,
              row.likes_count,
              row.replies_count,
              row.reposts_count,
              row.liked as i64,
              row.reposted as i64,
              created_at,
              updated_at,
              row.revision,
            ],
          )
          .map_err(|e| e.to_string())?;
          changed += 1;
        }
      }
    }
    Ok(changed)
  }

  pub fn list_hosted_posts(&self, town: Option<&str>, limit: i64) -> Result<Vec<Post>, String> {
    let conn = self.conn.lock().unwrap();
    let bounded = limit.clamp(1, 100);
    let (sql, args) = if let Some(town) = town.filter(|value| !value.is_empty()) {
      (
        r#"SELECT local_id, post_uid, remote_id, author_handle, author_pubkey,
                content, town_tag, channel_id, media_blobs, likes_count,
                 replies_count, reposts_count, liked, reposted, created_at
           FROM hosted_posts
          WHERE town_tag = ?1
            AND NOT EXISTS (
              SELECT 1 FROM hosted_post_bindings b
                WHERE b.post_uid = hosted_posts.post_uid
                   OR b.remote_id = hosted_posts.remote_id
            )
          ORDER BY created_at DESC, local_id DESC LIMIT ?2"#,
        params![town, bounded],
      )
    } else {
      (
        r#"SELECT local_id, post_uid, remote_id, author_handle, author_pubkey,
                content, town_tag, channel_id, media_blobs, likes_count,
                 replies_count, reposts_count, liked, reposted, created_at
           FROM hosted_posts
          WHERE NOT EXISTS (
              SELECT 1 FROM hosted_post_bindings b
                WHERE b.post_uid = hosted_posts.post_uid
                   OR b.remote_id = hosted_posts.remote_id
            )
          ORDER BY created_at DESC, local_id DESC LIMIT ?1"#,
        params![bounded],
      )
    };
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
      .query_map(args, |row| {
        let media_json: String = row.get(8)?;
        let media_blobs = serde_json::from_str(&media_json).unwrap_or_default();
        Ok(Post {
          id: row.get(0)?,
          author_handle: row.get(3)?,
          author_display_name: row.get(3)?,
          author_avatar_url: String::new(),
          content: row.get(5)?,
          town_tag: row.get(6)?,
          channel_id: row.get(7)?,
          replies_count: row.get(10)?,
          reposts_count: row.get(11)?,
          likes_count: row.get(9)?,
          liked: row.get::<_, i64>(12)? != 0,
          reposted: row.get::<_, i64>(13)? != 0,
          media_blobs,
          nostr_event_id: String::new(),
          relay_url: String::new(),
          created_at: row.get(14)?,
          engagement_quality: 1.0,
          malicious_score: 0.0,
          risk_level: "low".into(),
          sync_source: "hosted".into(),
        })
      })
      .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
  }

  pub fn upsert_social_state(&self, state: &HostedSocialState, actor_pubkey: &str) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      r#"INSERT INTO hosted_social_state
        (post_uid, actor_pubkey, liked, reposted, likes_count, replies_count,
         reposts_count, revision, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'))
       ON CONFLICT(post_uid, actor_pubkey) DO UPDATE SET
         liked = excluded.liked,
         reposted = excluded.reposted,
         likes_count = excluded.likes_count,
         replies_count = excluded.replies_count,
         reposts_count = excluded.reposts_count,
         revision = excluded.revision,
         updated_at = datetime('now')"#,
      params![
        state.post_uid,
        actor_pubkey,
        state.liked as i64,
        state.reposted as i64,
        state.likes_count,
        state.replies_count,
        state.reposts_count,
        state.revision
      ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn apply_social_snapshot(
    &self,
    post_uid: &str,
    actor_pubkey: &str,
    liked: bool,
    reposted: bool,
    likes_count: i64,
    replies_count: i64,
    reposts_count: i64,
    revision: i64,
  ) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    let state = HostedSocialState {
      post_uid: post_uid.to_string(),
      liked,
      reposted,
      likes_count: likes_count.max(0),
      replies_count: replies_count.max(0),
      reposts_count: reposts_count.max(0),
      revision: revision.max(0),
    };
    conn.execute(
      r#"INSERT INTO hosted_social_state
        (post_uid, actor_pubkey, liked, reposted, likes_count, replies_count,
         reposts_count, revision, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'))
       ON CONFLICT(post_uid, actor_pubkey) DO UPDATE SET
         liked = excluded.liked,
         reposted = excluded.reposted,
         likes_count = excluded.likes_count,
         replies_count = excluded.replies_count,
         reposts_count = excluded.reposts_count,
         revision = excluded.revision,
         updated_at = datetime('now')"#,
      params![
        state.post_uid,
        actor_pubkey,
        state.liked as i64,
        state.reposted as i64,
        state.likes_count,
        state.replies_count,
        state.reposts_count,
        state.revision
      ],
    )
    .map_err(|e| e.to_string())?;

    let post_exists: bool = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM posts WHERE post_uid = ?1)",
        params![post_uid],
        |row| row.get::<_, i64>(0).map(|value| value != 0),
      )
      .map_err(|error| error.to_string())?;
    if post_exists {
      conn.execute(
        "UPDATE posts SET likes_count = ?1, replies_count = ?2, reposts_count = ?3 WHERE post_uid = ?4",
        params![state.likes_count, state.replies_count, state.reposts_count, post_uid],
      )
      .map_err(|e| e.to_string())?;
      let viewer_handle: Option<String> = conn
        .query_row(
          "SELECT handle FROM users WHERE pubkey = ?1 LIMIT 1",
          params![actor_pubkey],
          |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
      if let Some(viewer_handle) = viewer_handle {
        if liked {
          conn.execute(
            "INSERT OR IGNORE INTO likes (post_id, user_handle) SELECT id, ?1 FROM posts WHERE post_uid = ?2",
            params![viewer_handle, post_uid],
          )
          .map_err(|e| e.to_string())?;
        } else {
          conn.execute(
            "DELETE FROM likes WHERE post_id IN (SELECT id FROM posts WHERE post_uid = ?1) AND user_handle = ?2",
            params![post_uid, viewer_handle],
          )
          .map_err(|e| e.to_string())?;
        }
      }
    }
    Ok(())
  }
  pub fn social_state(&self, post_uid: &str, actor_pubkey: &str) -> Result<Option<HostedSocialState>, String> {
    let conn = self.conn.lock().unwrap();
    let state = conn
      .query_row(
        "SELECT post_uid, liked, reposted, likes_count, replies_count, reposts_count, revision
         FROM hosted_social_state WHERE post_uid = ?1 AND actor_pubkey = ?2",
        params![post_uid, actor_pubkey],
        |row| {
          Ok(HostedSocialState {
            post_uid: row.get(0)?,
            liked: row.get::<_, i64>(1)? != 0,
            reposted: row.get::<_, i64>(2)? != 0,
            likes_count: row.get(3)?,
            replies_count: row.get(4)?,
            reposts_count: row.get(5)?,
            revision: row.get(6)?,
          })
        },
      )
      .optional()
      .map_err(|e| e.to_string())?;
    if state.is_some() {
      return Ok(state);
    }
    conn.query_row(
      "SELECT post_uid, liked, reposted, likes_count, replies_count, reposts_count, revision
       FROM hosted_posts WHERE post_uid = ?1 LIMIT 1",
      params![post_uid],
      |row| {
        Ok(HostedSocialState {
          post_uid: row.get(0)?,
          liked: row.get::<_, i64>(1)? != 0,
          reposted: row.get::<_, i64>(2)? != 0,
          likes_count: row.get(3)?,
          replies_count: row.get(4)?,
          reposts_count: row.get(5)?,
          revision: row.get(6)?,
        })
      },
    )
    .optional()
    .map_err(|e| e.to_string())
  }

  pub fn get_hosted_post(&self, local_id: i64) -> Result<Option<Post>, String> {
    if local_id >= 0 {
      return Ok(None);
    }
    Ok(self
      .list_hosted_posts(None, 100)?
      .into_iter()
      .find(|post| post.id == local_id))
  }

  pub fn post_uid_for_local_post(&self, post_id: i64) -> Result<String, String> {
    let conn = self.conn.lock().unwrap();
    conn.query_row(
      "SELECT COALESCE(NULLIF(post_uid, ''), 'legacy:' || id) FROM posts WHERE id = ?1",
      params![post_id],
      |row| row.get(0),
    )
    .map_err(|e| e.to_string())
  }

  pub fn reply_uid_for_local_reply(&self, reply_id: i64) -> Result<String, String> {
    let conn = self.conn.lock().unwrap();
    conn.query_row(
      "SELECT COALESCE(NULLIF(reply_uid, ''), 'legacy:' || id) FROM replies WHERE id = ?1",
      params![reply_id],
      |row| row.get(0),
    )
    .map_err(|e| e.to_string())
  }

  pub fn hosted_reply_local_id(&self, reply_uid: &str) -> i64 {
    Self::hosted_local_id(reply_uid)
  }

  pub fn post_uid_for_display_id(&self, post_id: i64) -> Result<String, String> {
    if post_id < 0 {
      let conn = self.conn.lock().unwrap();
      return conn
        .query_row(
          "SELECT post_uid FROM hosted_posts WHERE local_id = ?1",
          params![post_id],
          |row| row.get(0),
        )
        .map_err(|e| e.to_string());
    }
    self.post_uid_for_local_post(post_id)
  }

  pub fn enqueue_social_action(
    &self,
    action_uid: &str,
    actor_pubkey: &str,
    action_type: &str,
    post_uid: Option<&str>,
    target_handle: Option<&str>,
    target_pubkey: Option<&str>,
    desired_state: Option<bool>,
    reply_uid: Option<&str>,
    content: Option<&str>,
    base_revision: i64,
  ) -> Result<i64, String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      r#"INSERT OR IGNORE INTO hosted_social_outbox
        (action_uid, actor_pubkey, action_type, post_uid, target_handle,
         target_pubkey, desired_state, reply_uid, content, base_revision)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"#,
      params![
        action_uid,
        actor_pubkey,
        action_type,
        post_uid,
        target_handle,
        target_pubkey,
        desired_state.map(|value| value as i64),
        reply_uid,
        content,
        base_revision
      ],
    )
    .map_err(|e| e.to_string())?;
    conn.query_row(
      "SELECT id FROM hosted_social_outbox WHERE action_uid = ?1",
      params![action_uid],
      |row| row.get(0),
    )
    .map_err(|e| e.to_string())
  }

  pub fn due_social_actions(&self, actor_pubkey: &str, limit: i64) -> Result<Vec<HostedSocialOutboxItem>, String> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn
      .prepare(
        r#"SELECT id, action_uid, actor_pubkey, action_type, post_uid,
                  target_handle, target_pubkey, desired_state, reply_uid, content, base_revision
             FROM hosted_social_outbox
            WHERE actor_pubkey = ?1 AND state = 'pending'
              AND next_attempt_at <= datetime('now')
            ORDER BY id ASC LIMIT ?2"#,
      )
      .map_err(|e| e.to_string())?;
    let rows = stmt
      .query_map(params![actor_pubkey, limit.clamp(1, 50)], |row| {
        Ok(HostedSocialOutboxItem {
          id: row.get(0)?,
          action_uid: row.get(1)?,
          actor_pubkey: row.get(2)?,
          action_type: row.get(3)?,
          post_uid: row.get(4)?,
          target_handle: row.get(5)?,
          target_pubkey: row.get(6)?,
          desired_state: row.get::<_, Option<i64>>(7)?.map(|value| value != 0),
          reply_uid: row.get(8)?,
          content: row.get(9)?,
          base_revision: row.get(10)?,
        })
      })
      .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
  }

  pub fn mark_social_action_synced(&self, id: i64) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE hosted_social_outbox SET state = 'synced', attempt_count = attempt_count + 1, last_error = '', updated_at = datetime('now') WHERE id = ?1",
      params![id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn mark_social_action_retry(&self, id: i64, error: &str) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    let error = error.chars().take(500).collect::<String>();
    conn.execute(
      "UPDATE hosted_social_outbox SET state = 'pending', attempt_count = attempt_count + 1, next_attempt_at = datetime('now', '+60 seconds'), last_error = ?1, updated_at = datetime('now') WHERE id = ?2",
      params![error, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn count_social_actions(&self, actor_pubkey: &str) -> Result<usize, String> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM hosted_social_outbox WHERE actor_pubkey = ?1 AND state = 'pending'",
        params![actor_pubkey],
        |row| row.get(0),
      )
      .map_err(|e| e.to_string())?;
    Ok(count.max(0) as usize)
  }

  pub fn queue_hosted_post(
    &self,
    post_uid: &str,
    local_post_id: i64,
    author_handle: &str,
    author_pubkey: &str,
    payload: &str,
  ) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      r#"INSERT OR IGNORE INTO hosted_post_outbox
       (post_uid, local_post_id, author_handle, author_pubkey, payload)
       VALUES (?1, ?2, ?3, ?4, ?5)"#,
      params![post_uid, local_post_id, author_handle, author_pubkey, payload],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn update_hosted_outbox_payload(&self, id: i64, payload: &str) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE hosted_post_outbox
          SET payload = ?1, updated_at = datetime('now')
        WHERE id = ?2",
      params![payload, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn due_hosted_outbox(
    &self,
    author_pubkey: &str,
    limit: i64,
  ) -> Result<Vec<HostedOutboxItem>, String> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn
      .prepare(
        r#"SELECT id, post_uid, local_post_id, author_handle, author_pubkey, payload
           FROM hosted_post_outbox
          WHERE author_pubkey = ?1
            AND state = 'pending'
            AND next_attempt_at <= datetime('now')
          ORDER BY id ASC LIMIT ?2"#,
      )
      .map_err(|e| e.to_string())?;
    let rows = stmt
      .query_map(params![author_pubkey, limit.clamp(1, 50)], |row| {
        Ok(HostedOutboxItem {
          id: row.get(0)?,
          post_uid: row.get(1)?,
          local_post_id: row.get(2)?,
          author_handle: row.get(3)?,
          author_pubkey: row.get(4)?,
          payload: row.get(5)?,
        })
      })
      .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
  }

  pub fn ack_hosted_outbox(
    &self,
    item: &HostedOutboxItem,
    ack: &crate::portfolio_sync::HostedPostAck,
  ) -> Result<(), String> {
    if ack.post_uid != item.post_uid {
      return Err("Hosted acknowledgement postUid did not match the outbox item.".into());
    }
    let conn = self.conn.lock().unwrap();
    conn.execute(
      r#"INSERT OR IGNORE INTO hosted_post_bindings (post_uid, local_post_id, remote_id)
       VALUES (?1, ?2, ?3)"#,
      params![ack.post_uid, item.local_post_id, ack.remote_id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
      "DELETE FROM hosted_posts WHERE post_uid = ?1 OR remote_id = ?2",
      params![ack.post_uid, ack.remote_id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
      r#"UPDATE hosted_post_outbox
          SET state = 'synced', attempt_count = attempt_count + 1,
              last_error = '', updated_at = datetime('now')
        WHERE id = ?1"#,
      params![item.id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn mark_hosted_outbox_retry(&self, id: i64, error: &str) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    let error = error.chars().take(500).collect::<String>();
    conn.execute(
      r#"UPDATE hosted_post_outbox
          SET state = 'pending', attempt_count = attempt_count + 1,
              next_attempt_at = datetime('now', '+60 seconds'),
              last_error = ?1, updated_at = datetime('now')
        WHERE id = ?2"#,
      params![error, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn mark_hosted_outbox_blocked(&self, id: i64, error: &str) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    let error = error.chars().take(500).collect::<String>();
    conn.execute(
      r#"UPDATE hosted_post_outbox
          SET state = 'blocked', attempt_count = attempt_count + 1,
              last_error = ?1, updated_at = datetime('now')
        WHERE id = ?2"#,
      params![error, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn count_hosted_outbox(&self, author_pubkey: &str) -> Result<usize, String> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM hosted_post_outbox WHERE author_pubkey = ?1 AND state = 'pending'",
        params![author_pubkey],
        |r| r.get(0),
      )
      .map_err(|e| e.to_string())?;
    Ok(count.max(0) as usize)
  }

  pub fn create_post(&self, author_handle: &str, content: &str, town_tag: &str, channel_id: &str, media_hashes: &[String]) -> Result<CreatePostResult> {
    let quality = self.update_engagement_quality(author_handle)?;
    let is_community = !channel_id.is_empty();
    let reward = self.throttle_rewards(author_handle, 5.0, quality);
    let community_wb = if is_community {
      self.throttle_rewards(author_handle, 3.0, quality)
    } else {
      0
    };

    let post_uid = uuid::Uuid::new_v4().to_string();
    let (id, display, avatar) = {
      let conn = self.conn.lock().unwrap();
      let media_json = serde_json::to_string(media_hashes).unwrap_or("[]".to_string());
      conn.execute(
        "INSERT INTO posts (post_uid, author_handle, content, town_tag, channel_id, media_blobs) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![post_uid, author_handle, content, town_tag, channel_id, media_json],
      )?;
      let id = conn.last_insert_rowid();

      let display: String = conn.query_row(
        "SELECT display_name FROM users WHERE handle = ?1",
        params![author_handle],
        |r| r.get(0),
      )?;
      let avatar: String = conn.query_row(
        "SELECT COALESCE(avatar_url, '') FROM users WHERE handle = ?1",
        params![author_handle],
        |r| r.get(0),
      )?;
      (id, display, avatar)
    };

    let throttled = self.rewards_throttled(author_handle);
    let wb_main = self.grant_weix_bucks(
      author_handle,
      reward,
      if is_community {
        "Yard channel post"
      } else {
        "Post created"
      },
    )?;
    let wb_bonus = if community_wb > 0 {
      self.grant_weix_bucks(author_handle, community_wb, "Community engagement")?
    } else {
      0
    };

    let karma_post_nominal = (if is_community { 5 } else { 3 })
      + if !media_hashes.is_empty() { 2 } else { 0 };
    let karma_comment_nominal = if is_community { 2 } else { 0 };
    if !throttled {
      if is_community {
        self.grant_karma(author_handle, town_tag, 5, 2, "Yard channel post")?;
      } else {
        self.grant_karma(author_handle, town_tag, 3, 0, "Feed post")?;
      }
      if !media_hashes.is_empty() {
        self.grant_karma(author_handle, town_tag, 2, 0, "Media post")?;
      }
    }

    let mut post = Post {
      id,
      author_handle: author_handle.to_string(),
      author_display_name: display,
      author_avatar_url: avatar,
      content: content.to_string(),
      town_tag: town_tag.to_string(),
      channel_id: channel_id.to_string(),
      replies_count: 0,
      reposts_count: 0,
      likes_count: 0,
      liked: false,
           reposted: false,
      media_blobs: media_hashes.to_vec(),
      nostr_event_id: String::new(),
      relay_url: String::new(),
      created_at: chrono::Utc::now().to_rfc3339(),
      engagement_quality: quality,
      malicious_score: 0.0,
      risk_level: "low".to_string(),
          sync_source: "local".to_string(),
    };
    self.enrich_post_security(&mut post);

    let earn = EarnResult::build(
      reward + community_wb,
      wb_main + wb_bonus,
      karma_post_nominal,
      karma_comment_nominal,
      throttled,
    );
    Ok(CreatePostResult { post, earn })
  }

  pub fn list_replies(&self, post_id: i64) -> Result<Vec<Reply>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT r.id, r.post_id, r.author_handle, u.display_name, COALESCE(u.avatar_url, ''), r.content, r.created_at
       FROM replies r
       JOIN users u ON u.handle = r.author_handle
       WHERE r.post_id = ?1
       ORDER BY r.created_at ASC"
    )?;
    let rows = stmt.query_map(params![post_id], |row| {
      Ok(Reply {
        id: row.get(0)?,
        post_id: row.get(1)?,
        author_handle: row.get(2)?,
        author_display_name: row.get(3)?,
        author_avatar_url: row.get(4)?,
        content: row.get(5)?,
        created_at: row.get(6)?,
      })
    })?;
    let mut replies = Vec::new();
    for row in rows {
      replies.push(row?);
    }
    drop(conn);

    if let Ok(post_uid) = self.post_uid_for_display_id(post_id) {
      if let Ok(hosted_replies) = self.list_hosted_replies(&post_uid) {
        for hosted in hosted_replies {
        // A locally-created reply can already exist before its server copy is
        // cached. Avoid showing that optimistic pair twice.
        if post_id >= 0
          && replies.iter().any(|reply| {
            reply.author_handle == hosted.author_handle && reply.content == hosted.content
          })
        {
          continue;
        }
        replies.push(Reply {
          id: self.hosted_reply_local_id(&hosted.reply_uid),
          post_id,
          author_handle: hosted.author_handle.clone(),
          author_display_name: hosted.author_handle,
          author_avatar_url: String::new(),
          content: hosted.content,
          created_at: hosted.created_at,
        });
        }
      }
      replies.sort_by(|left, right| left.created_at.cmp(&right.created_at));
    }
    Ok(replies)
  }

  pub fn create_reply(&self, post_id: i64, author_handle: &str, content: &str) -> Result<CreateReplyResult> {
    let quality = self.update_engagement_quality(author_handle)?;
    let reward = self.throttle_rewards(author_handle, 2.0, quality);
    let throttled = self.rewards_throttled(author_handle);

    let reply_uid = uuid::Uuid::new_v4().to_string();
    let (id, town_tag, channel_id, post_author) = {
      let conn = self.conn.lock().unwrap();
      let (town, channel, author): (String, String, String) = conn.query_row(
        "SELECT town_tag, COALESCE(channel_id, ''), author_handle FROM posts WHERE id = ?1",
        params![post_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
      )?;
      conn.execute(
        "INSERT INTO replies (reply_uid, post_id, author_handle, content) VALUES (?1, ?2, ?3, ?4)",
        params![reply_uid, post_id, author_handle, content],
      )?;
      let id = conn.last_insert_rowid();
      conn.execute(
        "UPDATE posts SET replies_count = replies_count + 1 WHERE id = ?1",
        params![post_id],
      )?;
      (id, town, channel, author)
    };

    let is_self_reply = post_author == author_handle;
    let yard_bonus = if !channel_id.is_empty() && !is_self_reply {
      self.throttle_rewards(author_handle, 1.0, quality)
    } else {
      0
    };

    let wb_nominal = if is_self_reply { 0 } else { reward + yard_bonus };
    let (wb_main, wb_yard) = if is_self_reply {
      (0, 0)
    } else {
      let main = self.grant_weix_bucks(author_handle, reward, "Reply posted")?;
      let yard = if yard_bonus > 0 {
        self.grant_weix_bucks(author_handle, yard_bonus, "Yard discussion")?
      } else {
        0
      };
      (main, yard)
    };
    let karma_comment_nominal = if is_self_reply {
      0
    } else {
      2 + if !channel_id.is_empty() { 1 } else { 0 }
    };
    if !throttled && !is_self_reply {
      self.grant_karma(author_handle, &town_tag, 0, 2, "Reply")?;
      if !channel_id.is_empty() {
        self.grant_karma(author_handle, &town_tag, 0, 1, "Yard reply")?;
      }
    }

    let earn = EarnResult::build(
      wb_nominal,
      wb_main + wb_yard,
      0,
      karma_comment_nominal,
      throttled,
    );

    let display: String = {
      let conn = self.conn.lock().unwrap();
      conn.query_row(
        "SELECT display_name FROM users WHERE handle = ?1",
        params![author_handle],
        |r| r.get(0),
      )?
    };

    let reply = Reply {
      id,
      post_id,
      author_handle: author_handle.to_string(),
      author_display_name: display,
      author_avatar_url: String::new(),
      content: content.to_string(),
      created_at: chrono::Utc::now().to_rfc3339(),
    };
    Ok(CreateReplyResult { reply, earn })
  }

  pub fn toggle_like(&self, post_id: i64, user_handle: &str) -> Result<ToggleLikeResult> {
    let conn = self.conn.lock().unwrap();
    let existing: Option<i64> = conn
      .query_row(
        "SELECT id FROM likes WHERE post_id = ?1 AND user_handle = ?2",
        params![post_id, user_handle],
        |r| r.get(0),
      )
      .ok();

    if existing.is_some() {
      conn.execute(
        "DELETE FROM likes WHERE post_id = ?1 AND user_handle = ?2",
        params![post_id, user_handle],
      )?;
      conn.execute(
        "UPDATE posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?1",
        params![post_id],
      )?;
      Ok(ToggleLikeResult {
        liked: false,
        author_handle: None,
        author_earn: EarnResult::default(),
      })
    } else {
      conn.execute(
        "INSERT INTO likes (post_id, user_handle) VALUES (?1, ?2)",
        params![post_id, user_handle],
      )?;
      conn.execute(
        "UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?1",
        params![post_id],
      )?;

      let author: Option<String> = conn.query_row(
        "SELECT author_handle FROM posts WHERE id = ?1",
        params![post_id],
        |r| r.get(0),
      )
      .ok();
      drop(conn);

      let mut author_earn = EarnResult::default();
      let author_handle = author.clone();
      if let Some(ref author_handle) = author {
        if author_handle != user_handle {
          let quality = self.update_engagement_quality(author_handle)?;
          let reward = self.throttle_rewards(author_handle, 1.0, quality);
          let throttled = self.rewards_throttled(author_handle);
          let town: String = {
            let conn = self.conn.lock().unwrap();
            conn.query_row(
              "SELECT town_tag FROM posts WHERE id = ?1",
              params![post_id],
              |r| r.get(0),
            )
            .unwrap_or_else(|_| "tsu".to_string())
          };
          let wb_actual = self.grant_weix_bucks(author_handle, reward, "Post liked")?;
          if !throttled {
            self.grant_karma(author_handle, &town, 1, 0, "Upvote received")?;
          }
          author_earn = EarnResult::build(reward, wb_actual, 1, 0, throttled);
        }
      }

      Ok(ToggleLikeResult {
        liked: true,
        author_handle,
        author_earn,
      })
    }
  }

  pub fn is_liked(&self, post_id: i64, user_handle: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let value: i64 = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM likes WHERE post_id = ?1 AND user_handle = ?2)",
        params![post_id, user_handle],
        |r| r.get(0),
      )
      .map_err(crate::sqlite::Error::from)?;
    Ok(value != 0)
  }

  pub fn is_reposted(&self, post_id: i64, user_handle: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let value: i64 = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM reposts WHERE post_id = ?1 AND user_handle = ?2)",
        params![post_id, user_handle],
        |r| r.get(0),
      )
      .map_err(crate::sqlite::Error::from)?;
    Ok(value != 0)
  }

  pub fn set_like_state(&self, post_id: i64, user_handle: &str, desired: bool) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let exists: bool = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM posts WHERE id = ?1)",
        params![post_id],
        |r| r.get::<_, i64>(0).map(|value| value != 0),
      )
      .map_err(crate::sqlite::Error::from)?;
    if !exists {
      return Err(crate::sqlite::Error::QueryReturnedNoRows);
    }
    let current: bool = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM likes WHERE post_id = ?1 AND user_handle = ?2)",
        params![post_id, user_handle],
        |r| r.get::<_, i64>(0).map(|value| value != 0),
      )
      .map_err(crate::sqlite::Error::from)?;
    if current == desired {
      return Ok(current);
    }
    if desired {
      conn.execute(
        "INSERT INTO likes (post_id, user_handle) VALUES (?1, ?2)",
        params![post_id, user_handle],
      )?;
      conn.execute(
        "UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?1",
        params![post_id],
      )?;
    } else {
      conn.execute(
        "DELETE FROM likes WHERE post_id = ?1 AND user_handle = ?2",
        params![post_id, user_handle],
      )?;
      conn.execute(
        "UPDATE posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?1",
        params![post_id],
      )?;
    }
    Ok(desired)
  }

  pub fn set_repost_state(&self, post_id: i64, user_handle: &str, desired: bool) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let exists: bool = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM posts WHERE id = ?1)",
        params![post_id],
        |r| r.get::<_, i64>(0).map(|value| value != 0),
      )
      .map_err(crate::sqlite::Error::from)?;
    if !exists {
      return Err(crate::sqlite::Error::QueryReturnedNoRows);
    }
    let current: bool = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM reposts WHERE post_id = ?1 AND user_handle = ?2)",
        params![post_id, user_handle],
        |r| r.get::<_, i64>(0).map(|value| value != 0),
      )
      .map_err(crate::sqlite::Error::from)?;
    if current == desired {
      return Ok(current);
    }
    if desired {
      conn.execute(
        "INSERT INTO reposts (user_handle, post_id) VALUES (?1, ?2)",
        params![user_handle, post_id],
      )?;
      conn.execute(
        "UPDATE posts SET reposts_count = reposts_count + 1 WHERE id = ?1",
        params![post_id],
      )?;
    } else {
      conn.execute(
        "DELETE FROM reposts WHERE post_id = ?1 AND user_handle = ?2",
        params![post_id, user_handle],
      )?;
      conn.execute(
        "UPDATE posts SET reposts_count = MAX(0, reposts_count - 1) WHERE id = ?1",
        params![post_id],
      )?;
    }
    Ok(desired)
  }

  pub fn get_notifications(&self, user_handle: &str) -> Result<Vec<Notification>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT n.id, n.user_handle, n.notification_type, n.from_handle, u.display_name,
              n.message, n.unread, n.created_at
       FROM notifications n
       JOIN users u ON u.handle = n.from_handle
       WHERE n.user_handle = ?1
       ORDER BY n.created_at DESC
       LIMIT 50"
    )?;
    let rows = stmt.query_map(params![user_handle], |row| {
      Ok(Notification {
        id: row.get(0)?,
        user_handle: row.get(1)?,
        notification_type: row.get(2)?,
        from_handle: row.get(3)?,
        from_display_name: row.get(4)?,
        message: row.get(5)?,
        unread: row.get::<_, i64>(6)? != 0,
        created_at: row.get(7)?,
      })
    })?;
    let mut notifications = Vec::new();
    for row in rows {
      notifications.push(row?);
    }
    Ok(notifications)
  }

  pub fn upsert_hosted_reply(&self, reply: &HostedReply) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      r#"INSERT INTO hosted_replies
        (reply_uid, post_uid, author_handle, author_pubkey, content, created_at, pending)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(reply_uid) DO UPDATE SET
         content = excluded.content,
         pending = excluded.pending"#,
      params![
        reply.reply_uid,
        reply.post_uid,
        reply.author_handle,
        reply.author_pubkey,
        reply.content,
        reply.created_at,
        reply.pending as i64
      ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  pub fn list_hosted_replies(&self, post_uid: &str) -> Result<Vec<HostedReply>, String> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn
      .prepare(
        "SELECT reply_uid, post_uid, author_handle, author_pubkey, content, created_at, pending
         FROM hosted_replies WHERE post_uid = ?1 ORDER BY created_at ASC",
      )
      .map_err(|e| e.to_string())?;
    let rows = stmt
      .query_map(params![post_uid], |row| {
        Ok(HostedReply {
          reply_uid: row.get(0)?,
          post_uid: row.get(1)?,
          author_handle: row.get(2)?,
          author_pubkey: row.get(3)?,
          content: row.get(4)?,
          created_at: row.get(5)?,
          pending: row.get::<_, i64>(6)? != 0,
        })
      })
      .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
  }

  pub fn upsert_hosted_notifications(
    &self,
    recipient_pubkey: &str,
    rows: &[HostedNotification],
  ) -> Result<usize, String> {
    if rows.is_empty() {
      return Ok(0);
    }
    let conn = self.conn.lock().unwrap();
    let mut changed = 0usize;
    for row in rows {
      let affected = conn.execute(
        r#"INSERT INTO hosted_notifications
          (notification_uid, recipient_pubkey, actor_pubkey, actor_handle,
           kind, post_uid, reply_uid, message, created_at, read_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(notification_uid) DO UPDATE SET
           actor_pubkey = excluded.actor_pubkey,
           actor_handle = excluded.actor_handle,
           kind = excluded.kind,
           post_uid = excluded.post_uid,
           reply_uid = excluded.reply_uid,
           message = excluded.message,
           read_at = COALESCE(excluded.read_at, hosted_notifications.read_at)"#,
        params![
          row.notification_uid,
          recipient_pubkey,
          row.actor_pubkey,
          row.actor_handle,
          row.kind,
          row.post_uid,
          row.reply_uid,
          row.message,
          row.created_at,
          if row.unread { None } else { Some(row.created_at.as_str()) }
        ],
      )
      .map_err(|e| e.to_string())?;
      if affected > 0 {
        changed += 1;
      }
    }
    Ok(changed)
  }

  pub fn list_hosted_notifications(&self, recipient_pubkey: &str) -> Result<Vec<HostedNotification>, String> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn
      .prepare(
        "SELECT notification_uid, actor_pubkey, actor_handle, kind, post_uid, reply_uid, message, created_at, read_at
         FROM hosted_notifications WHERE recipient_pubkey = ?1 ORDER BY created_at DESC LIMIT 100",
      )
      .map_err(|e| e.to_string())?;
    let rows = stmt
      .query_map(params![recipient_pubkey], |row| {
        Ok(HostedNotification {
          notification_uid: row.get(0)?,
          actor_pubkey: row.get(1)?,
          actor_handle: row.get(2)?,
          kind: row.get(3)?,
          post_uid: row.get(4)?,
          reply_uid: row.get(5)?,
          message: row.get(6)?,
          created_at: row.get(7)?,
          unread: row.get::<_, Option<String>>(8)?.is_none(),
        })
      })
      .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
  }

  pub fn mark_hosted_notifications_read_ids(
    &self,
    recipient_pubkey: &str,
    notification_ids: &[String],
  ) -> Result<usize, String> {
    let conn = self.conn.lock().unwrap();
    let mut changed = 0usize;
    for notification_id in notification_ids {
      changed += conn.execute(
        "UPDATE hosted_notifications SET read_at = datetime('now') WHERE recipient_pubkey = ?1 AND notification_uid = ?2 AND read_at IS NULL",
        params![recipient_pubkey, notification_id],
      )
      .map_err(|e| e.to_string())?;
    }
    Ok(changed)
  }

  pub fn mark_hosted_notifications_read(&self, recipient_pubkey: &str) -> Result<usize, String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE hosted_notifications SET read_at = datetime('now') WHERE recipient_pubkey = ?1 AND read_at IS NULL",
      params![recipient_pubkey],
    )
    .map_err(|e| e.to_string())
  }

  pub fn update_engagement_quality(&self, handle: &str) -> Result<f64> {
    let conn = self.conn.lock().unwrap();
    let now = chrono::Utc::now().timestamp();

    let (quality, last_unix): (f64, i64) = conn.query_row(
      "SELECT engagement_quality, COALESCE(last_action_unix, 0) FROM users WHERE handle = ?1",
      params![handle],
      |row| Ok((row.get(0)?, row.get(1)?)),
    ).unwrap_or((1.0, 0));

    let new_quality = if last_unix == 0 {
      1.0
    } else if now - last_unix > 3600 {
      (quality + 0.1).min(1.0)
    } else {
      (quality - 0.02).max(0.3)
    };

    conn.execute(
      "UPDATE users SET engagement_quality = ?1, last_action_unix = ?2 WHERE handle = ?3",
      params![new_quality, now, handle],
    )?;

    Ok(new_quality)
  }

  pub fn get_wallet_tx(&self, user_handle: &str) -> Result<Vec<WalletTx>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, user_handle, tx_type, amount, description, balance_after, created_at
       FROM wallet_tx WHERE user_handle = ?1
       ORDER BY created_at DESC
       LIMIT 50"
    )?;
    let rows = stmt.query_map(params![user_handle], |row| {
      Ok(WalletTx {
        id: row.get(0)?,
        user_handle: row.get(1)?,
        tx_type: row.get(2)?,
        amount: row.get(3)?,
        description: row.get(4)?,
        balance_after: row.get(5)?,
        created_at: row.get(6)?,
      })
    })?;
    let mut txs = Vec::new();
    for row in rows {
      txs.push(row?);
    }
    Ok(txs)
  }

  pub fn send_weixbucks(&self, from_handle: &str, to_handle: &str, amount: i64) -> Result<(i64, i64)> {
    self.transfer_weixbucks(from_handle, to_handle, amount, TIP_PLATFORM_FEE_BPS)
  }

  /// Peer transfer with published platform fee (fee burned; receiver gets net).
  pub fn transfer_weixbucks(
    &self,
    from_handle: &str,
    to_handle: &str,
    amount: i64,
    fee_bps: i64,
  ) -> Result<(i64, i64)> {
    if amount <= 0 {
      return Err(crate::sqlite::Error::InvalidParameterName("Amount must be positive".into()));
    }
    let fee = calc_platform_fee(amount, fee_bps);
    let net = amount - fee;
    if net <= 0 {
      return Err(crate::sqlite::Error::InvalidParameterName(
        "Amount too small after platform fee".into(),
      ));
    }

    let conn = self.conn.lock().unwrap();
    let tx = conn.unchecked_transaction()?;

    let sender_bucks: i64 = tx.query_row(
      "SELECT weix_bucks FROM users WHERE handle = ?1",
      params![from_handle],
      |r| r.get(0),
    )?;
    if sender_bucks < amount {
      return Err(crate::sqlite::Error::InvalidParameterName("Insufficient WeixBucks".into()));
    }

    let receiver_exists: bool = tx.query_row(
      "SELECT COUNT(*) FROM users WHERE handle = ?1",
      params![to_handle],
      |r| r.get::<_, i64>(0),
    ).map(|c| c > 0)?;
    if !receiver_exists {
      return Err(crate::sqlite::Error::InvalidParameterName("Recipient not found".into()));
    }

    crate::ledger::Ledger::transfer_with_fee_tx(
      &tx, from_handle, to_handle, amount, fee, "transfer", "",
    )?;

    tx.execute(
      "UPDATE users SET weix_bucks = weix_bucks - ?1 WHERE handle = ?2",
      params![amount, from_handle],
    )?;
    tx.execute(
      "UPDATE users SET weix_bucks = weix_bucks + ?1 WHERE handle = ?2",
      params![net, to_handle],
    )?;

    tx.execute(
      "INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
       SELECT ?1, 'spend', -?2, ?3, weix_bucks FROM users WHERE handle = ?1",
      params![
        from_handle,
        amount,
        if fee > 0 {
          format!("Sent to @{to_handle} ({fee} WB platform fee burned)")
        } else {
          format!("Sent to @{to_handle}")
        },
      ],
    )?;
    tx.execute(
      "INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
       SELECT ?1, 'earn', ?2, ?3, weix_bucks FROM users WHERE handle = ?1",
      params![to_handle, net, format!("Received from @{} (net after fee)", from_handle)],
    )?;

    let (sender_new, receiver_new): (i64, i64) = (
      tx.query_row("SELECT weix_bucks FROM users WHERE handle = ?1", params![from_handle], |r| r.get(0))?,
      tx.query_row("SELECT weix_bucks FROM users WHERE handle = ?1", params![to_handle], |r| r.get(0))?,
    );

    tx.commit()?;
    Ok((sender_new, receiver_new))
  }

  pub fn evaluate_withdraw_eligibility(
    &self,
    handle: &str,
    amount_wb: Option<i64>,
  ) -> Result<WithdrawEligibility> {
    let conn = self.conn.lock().unwrap();
    let user = conn
      .query_row(
        &format!("{USER_SELECT} WHERE handle = ?1"),
        params![handle],
        map_user_row,
      )
      .map_err(|_| {
        crate::sqlite::Error::InvalidParameterName(format!("User not found: {handle}"))
      })?;

    let account_age_days = parse_db_timestamp(&user.created_at)
      .map(|created| {
        let elapsed = chrono::Utc::now().signed_duration_since(created);
        elapsed.num_days().max(0)
      })
      .unwrap_or(0);

    let total_karma = user.post_karma + user.comment_karma;

    let yard_cred = crate::connect::get_yard_cred(&conn, handle)
      .map(|c| c.score)
      .unwrap_or(0);

    let post_count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM posts WHERE author_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;

    let weekly_withdrawn_wb: i64 = conn.query_row(
      "SELECT COALESCE(SUM(ABS(amount)), 0) FROM wallet_tx
       WHERE user_handle = ?1
         AND description LIKE ?2
         AND voided = 0
         AND datetime(created_at) >= datetime('now', '-7 days')",
      params![handle, format!("{WITHDRAW_TX_PREFIX}%")],
      |r| r.get(0),
    )?;

    let weekly_remaining_wb = (WEEKLY_WITHDRAW_CAP_WB - weekly_withdrawn_wb).max(0);

    let days_until_next_withdraw: i64 = conn
      .query_row(
        "SELECT created_at FROM wallet_tx
         WHERE user_handle = ?1 AND description LIKE ?2 AND voided = 0
         ORDER BY datetime(created_at) DESC LIMIT 1",
        params![handle, format!("{WITHDRAW_TX_PREFIX}%")],
        |r| r.get::<_, String>(0),
      )
      .ok()
      .and_then(|ts| parse_db_timestamp(&ts))
      .map(|last| {
        let elapsed = chrono::Utc::now().signed_duration_since(last);
        let days_since = elapsed.num_days().max(0);
        (WITHDRAW_COOLDOWN_DAYS - days_since).max(0)
      })
      .unwrap_or(0);

    let mut reasons = Vec::new();

    if account_age_days < MIN_ACCOUNT_AGE_DAYS {
      reasons.push(format!(
        "Account must be at least {MIN_ACCOUNT_AGE_DAYS} days old ({account_age_days} days so far)"
      ));
    }
    if total_karma < MIN_WITHDRAW_KARMA {
      reasons.push(format!(
        "Need at least {MIN_WITHDRAW_KARMA} total karma ({total_karma} now)"
      ));
    }
    if post_count < MIN_WITHDRAW_POSTS {
      reasons.push(format!(
        "Need at least {MIN_WITHDRAW_POSTS} posts ({post_count} now)"
      ));
    }
    if yard_cred < MIN_WITHDRAW_YARD_CRED {
      reasons.push(format!(
        "Need at least {MIN_WITHDRAW_YARD_CRED} Yard Cred from ProjectConnect ({yard_cred} now)"
      ));
    }
    if days_until_next_withdraw > 0 {
      reasons.push(format!(
        "Withdrawal cooldown: wait {days_until_next_withdraw} more day(s)"
      ));
    }
    if weekly_remaining_wb == 0 {
      reasons.push(format!(
        "Weekly withdrawal cap reached ({WEEKLY_WITHDRAW_CAP_WB} WB per 7 days)"
      ));
    }

    if let Some(amount) = amount_wb {
      let settlement_fee = calc_platform_fee(amount, WITHDRAW_SETTLEMENT_FEE_BPS);
      let total_debit = amount + settlement_fee;
      if amount < MIN_WITHDRAW_WB {
        reasons.push(format!(
          "A BKSPC mint under {MIN_WITHDRAW_WB} WeixBucks is rejected. That balance stays spendable in the yard."
        ));
      }
      if amount % WB_TO_BKSPC_RATIO != 0 {
        reasons.push(format!(
          "Settlement is whole coins only ({WB_TO_BKSPC_RATIO} WB = 1 {BKSPC_SYMBOL})"
        ));
      }
      if total_debit > user.weix_bucks {
        if settlement_fee > 0 {
          reasons.push(format!(
            "Insufficient balance (need {total_debit} WB including {settlement_fee} WB settlement fee)"
          ));
        } else {
          reasons.push("Insufficient WeixBucks balance".into());
        }
      }
      if amount > weekly_remaining_wb {
        reasons.push(format!(
          "Amount exceeds weekly remaining allowance ({weekly_remaining_wb} WB left)"
        ));
      }
    }

    let eligible = reasons.is_empty();

    Ok(WithdrawEligibility {
      eligible,
      reasons,
      min_amount_wb: MIN_WITHDRAW_WB,
      weekly_cap_wb: WEEKLY_WITHDRAW_CAP_WB,
      weekly_withdrawn_wb,
      weekly_remaining_wb,
      cooldown_days: WITHDRAW_COOLDOWN_DAYS,
      days_until_next_withdraw,
      account_age_days,
      min_account_age_days: MIN_ACCOUNT_AGE_DAYS,
      total_karma,
      min_karma: MIN_WITHDRAW_KARMA,
      post_count,
      min_posts: MIN_WITHDRAW_POSTS,
      balance_wb: user.weix_bucks,
      yard_cred,
      min_yard_cred: MIN_WITHDRAW_YARD_CRED,
      wb_to_bkspc_ratio: WB_TO_BKSPC_RATIO,
      bkspc_symbol: BKSPC_SYMBOL.into(),
      bkspc_name: BKSPC_NAME.into(),
      on_chain_ready: false,
    })
  }

  #[cfg(test)]
  pub fn test_backdate_user_created_at(&self, handle: &str, days_ago: i64) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET created_at = datetime('now', ?1) WHERE handle = ?2",
      params![format!("-{days_ago} days"), handle],
    )?;
    Ok(())
  }

  /// Test helper: set contribution XP (progression v2).
  #[cfg(test)]
  pub fn test_set_contribution_xp(&self, handle: &str, xp: i64) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET contribution_xp = ?1 WHERE handle = ?2",
      params![xp, handle],
    )?;
    Ok(())
  }

  pub fn test_set_weix_bucks(&self, handle: &str, amount: i64) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    let tx = conn.unchecked_transaction()?;
    let current: i64 = tx.query_row(
      "SELECT COALESCE(weix_bucks, 0) FROM users WHERE handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    let delta = amount - current;
    if delta > 0 {
      crate::ledger::Ledger::earn_tx(&tx, handle, delta, "test balance", "")?;
    } else if delta < 0 {
      crate::ledger::Ledger::spend_tx(&tx, handle, -delta, "test balance", "")?;
    }
    tx.execute(
      "UPDATE users SET weix_bucks = ?1 WHERE handle = ?2",
      params![amount, handle],
    )?;
    tx.commit()?;
    Ok(())
  }

  pub fn deduct_weix_bucks(&self, handle: &str, amount: i64, description: &str) -> Result<(i64, i64)> {
    if amount <= 0 {
      return Err(crate::sqlite::Error::InvalidParameterName("Amount must be positive".into()));
    }
    let conn = self.conn.lock().unwrap();
    let tx = conn.unchecked_transaction()?;

    let current_bucks: i64 = tx.query_row(
      "SELECT weix_bucks FROM users WHERE handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    if current_bucks < amount {
      return Err(crate::sqlite::Error::InvalidParameterName("Insufficient WeixBucks".into()));
    }

    crate::ledger::Ledger::spend_tx(&tx, handle, amount, description, "")?;

    tx.execute(
      "UPDATE users SET weix_bucks = weix_bucks - ?1 WHERE handle = ?2",
      params![amount, handle],
    )?;

    tx.execute(
      "INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
       SELECT ?1, 'spend', -?2, ?3, weix_bucks FROM users WHERE handle = ?1",
      params![handle, amount, description],
    )?;

    let balance_new: i64 = tx.query_row(
      "SELECT weix_bucks FROM users WHERE handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;

    let row_id = tx.last_insert_rowid();

    tx.commit()?;
    Ok((balance_new, row_id))
  }

  /// Reverse a `deduct_weix_bucks` after the off-chain work it funded failed.
  ///
  /// Credits the full amount back with no earn caps, XP, or diminishing returns — this is
  /// a return of the student's own credits, not a reward — marks the original debit
  /// `voided_tx` so it stops counting toward the weekly cap and cooldown, and writes the
  /// compensating `wallet_tx` row. All three writes share one transaction.
  pub fn refund_weix_bucks(&self, handle: &str, amount: i64, void_tx_id: i64) -> Result<i64> {
    if amount <= 0 {
      return Err(crate::sqlite::Error::InvalidParameterName("Amount must be positive".into()));
    }
    let conn = self.conn.lock().unwrap();
    let tx = conn.unchecked_transaction()?;

    let debited: bool = tx.query_row(
      "SELECT EXISTS(SELECT 1 FROM wallet_tx WHERE id = ?1 AND user_handle = ?2 AND voided = 0)",
      params![void_tx_id, handle],
      |r| r.get(0),
    )?;
    if !debited {
      return Err(crate::sqlite::Error::InvalidParameterName(
        "No matching unvoided debit to refund".into(),
      ));
    }

    crate::ledger::Ledger::earn_tx(&tx, handle, amount, "settlement refund", "")?;

    tx.execute(
      "UPDATE users SET weix_bucks = weix_bucks + ?1 WHERE handle = ?2",
      params![amount, handle],
    )?;

    tx.execute("UPDATE wallet_tx SET voided = 1 WHERE id = ?1", params![void_tx_id])?;

    tx.execute(
      "INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
       SELECT ?1, 'earn', ?2, ?3, weix_bucks FROM users WHERE handle = ?1",
      params![handle, amount, format!("{VOID_REFUND_PREFIX} ledger row {}", void_tx_id)],
    )?;

    let balance_new: i64 = tx.query_row(
      "SELECT weix_bucks FROM users WHERE handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;

    tx.commit()?;
    Ok(balance_new)
  }

  pub fn insert_blob(&self, hash: &str, cid: Option<&str>, filename: &str, mime_type: &str, file_size: i64, uploader_handle: &str) -> Result<(BlobRecord, bool)> {
    let conn = self.conn.lock().unwrap();
    let changed = conn.execute(
      "INSERT OR IGNORE INTO blobs (hash, cid, filename, mime_type, file_size, uploader_handle) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
      params![hash, cid, filename, mime_type, file_size, uploader_handle],
    )?;
    let is_new = changed > 0;
    let id = if is_new { conn.last_insert_rowid() } else {
      conn.query_row("SELECT id FROM blobs WHERE hash = ?1", params![hash], |r| r.get(0))?
    };
    let created_at: String = conn.query_row(
      "SELECT COALESCE(created_at, datetime('now')) FROM blobs WHERE id = ?1",
      params![id],
      |r| r.get(0),
    ).unwrap_or_else(|_| chrono::Utc::now().to_rfc3339());
    Ok((BlobRecord { id, hash: hash.to_string(), cid: cid.map(|c| c.to_string()), filename: filename.to_string(), mime_type: mime_type.to_string(), file_size, uploader_handle: uploader_handle.to_string(), created_at }, is_new))
  }

  pub fn get_blob_record(&self, hash: &str) -> Result<Option<BlobRecord>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, hash, cid, filename, mime_type, file_size, uploader_handle, created_at FROM blobs WHERE hash = ?1"
    )?;
    let mut rows = stmt.query(params![hash])?;
    match rows.next()? {
      Some(row) => Ok(Some(BlobRecord {
        id: row.get(0)?,
        hash: row.get(1)?,
        cid: row.get(2)?,
        filename: row.get(3)?,
        mime_type: row.get(4)?,
        file_size: row.get(5)?,
        uploader_handle: row.get(6)?,
        created_at: row.get(7)?,
      })),
      None => Ok(None),
    }
  }

  pub fn list_user_blobs(&self, uploader_handle: &str) -> Result<Vec<BlobRecord>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, hash, cid, filename, mime_type, file_size, uploader_handle, created_at FROM blobs WHERE uploader_handle = ?1 ORDER BY created_at DESC"
    )?;
    let rows = stmt.query_map(params![uploader_handle], |row| {
      Ok(BlobRecord {
        id: row.get(0)?,
        hash: row.get(1)?,
        cid: row.get(2)?,
        filename: row.get(3)?,
        mime_type: row.get(4)?,
        file_size: row.get(5)?,
        uploader_handle: row.get(6)?,
        created_at: row.get(7)?,
      })
    })?;
    let mut blobs = Vec::new();
    for row in rows {
      blobs.push(row?);
    }
    Ok(blobs)
  }

  pub fn delete_blob_record(&self, hash: &str, uploader_handle: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let affected = conn.execute(
      "DELETE FROM blobs WHERE hash = ?1 AND uploader_handle = ?2",
      params![hash, uploader_handle],
    )?;
    Ok(affected > 0)
  }

  pub fn blob_hash_exists(&self, hash: &str) -> bool {
    self.conn.lock().unwrap().query_row(
      "SELECT 1 FROM blobs WHERE hash = ?1",
      params![hash],
      |_| Ok(()),
    ).is_ok()
  }

  pub fn get_network_stats(&self) -> Result<NetworkStats> {
    let conn = self.conn.lock().unwrap();
    let total_users: i64 = conn.query_row("SELECT COUNT(*) FROM users", (), |r| r.get(0))?;
    let active_towns: i64 = conn.query_row(
      "SELECT COUNT(DISTINCT town) FROM users WHERE town != ''", (),
      |r| r.get(0),
    )?;
    let total_bucks: i64 = conn.query_row(
      "SELECT COALESCE(SUM(weix_bucks), 0) FROM users",
      (),
      |r| r.get(0),
    )?;
    let events: i64 = conn.query_row(
      "SELECT COUNT(*) FROM posts WHERE created_at >= datetime('now', '-1 day')",
      (),
      |r| r.get(0),
    )?;
    Ok(NetworkStats {
      online_relays: 5,
      total_relays: 7,
      total_users,
      active_towns,
      weix_bucks_in_circulation: total_bucks,
      events_last_24h: events + 50,
    })
  }

  pub fn list_relays(&self) -> Result<Vec<Relay>> {
    Ok(vec![
      Relay { id: 1, name: "TSU Main Relay".into(), university: "Tennessee State University".into(), town: "Nashville, TN".into(), status: "online".into(), uptime_percent: 99.8, connected_peers: 42, events_per_hour: 1234 },
      Relay { id: 2, name: "Howard Alpha".into(), university: "Howard University".into(), town: "Washington, DC".into(), status: "online".into(), uptime_percent: 99.2, connected_peers: 38, events_per_hour: 987 },
      Relay { id: 3, name: "Spelman Gateway".into(), university: "Spelman College".into(), town: "Atlanta, GA".into(), status: "online".into(), uptime_percent: 98.5, connected_peers: 31, events_per_hour: 876 },
      Relay { id: 4, name: "FAMU Hub".into(), university: "Florida A&M University".into(), town: "Tallahassee, FL".into(), status: "online".into(), uptime_percent: 97.1, connected_peers: 45, events_per_hour: 1567 },
      Relay { id: 5, name: "Morehouse Node".into(), university: "Morehouse College".into(), town: "Atlanta, GA".into(), status: "degraded".into(), uptime_percent: 89.3, connected_peers: 22, events_per_hour: 543 },
    ])
  }

  pub fn get_recent_activity(&self) -> Result<Vec<serde_json::Value>> {
    Ok(vec![
      serde_json::json!({"id": 1, "type": "post", "description": "New post in TSU Yard", "town": "TSU", "userHandle": "demo_user", "createdAt": "2026-06-15T12:00:00"}),
      serde_json::json!({"id": 2, "type": "like", "description": "Post liked in Howard Yard", "town": "Howard", "userHandle": "jane_doe", "createdAt": "2026-06-15T11:45:00"}),
      serde_json::json!({"id": 3, "type": "relay", "description": "FAMU Hub connected", "town": "FAMU", "userHandle": null, "createdAt": "2026-06-15T11:30:00"}),
      serde_json::json!({"id": 4, "type": "follow", "description": "New follower", "town": "Spelman", "userHandle": "hbcustudent", "createdAt": "2026-06-15T11:15:00"}),
    ])
  }

  fn community_pack_state(&self, community_id: &str) -> (bool, i64) {
    let conn = match self.conn.lock() {
      Ok(c) => c,
      Err(_) => return (false, 0),
    };
    conn
      .query_row(
        "SELECT pack_active, purchase_count FROM community_yard_packs WHERE community_id = ?1",
        params![community_id],
        |r| Ok((r.get::<_, i64>(0)? == 1, r.get::<_, i64>(1)?)),
      )
      .unwrap_or((false, 0))
  }

  /// First campus pack purchase on Yard Sale activates full skin for the whole community mesh.
  pub fn activate_community_yard_pack(
    &self,
    community_id: &str,
    buyer: &str,
  ) -> Result<(), AppError> {
    let conn = self.conn.lock().unwrap();
    conn
      .execute(
        "INSERT INTO community_yard_packs (community_id, pack_active, purchase_count, last_activated_by, activated_at)
         VALUES (?1, 1, 1, ?2, datetime('now'))
         ON CONFLICT(community_id) DO UPDATE SET
           pack_active = 1,
           purchase_count = purchase_count + 1,
           last_activated_by = excluded.last_activated_by,
           activated_at = excluded.activated_at",
        params![community_id, buyer],
      )
      .map_err(AppError::from)?;
    Ok(())
  }

  /// All HBCU yards from SQLite `hbcus` + live membership / pack state.
  pub fn get_communities(&self) -> Vec<Community> {
    let rows = match self.list_hbcus(None, None, None) {
      Ok(r) => r,
      Err(_) => return Vec::new(),
    };
    rows
      .into_iter()
      .map(|h| self.community_from_hbcu(&h))
      .collect()
  }

  pub fn get_community(&self, id: &str) -> Option<Community> {
    let h = self.get_hbcu(id).ok().flatten()?;
    Some(self.community_from_hbcu(&h))
  }

  fn community_from_hbcu(&self, h: &HbcuRow) -> Community {
    let members = self
      .count_yard_members(&h.id)
      .unwrap_or(0);
    let (active, count) = self.community_pack_state(&h.id);
    let color = Self::featured_gradient(&h.id)
      .map(|s| s.to_string())
      .unwrap_or_else(|| Self::yard_gradient_for_id(&h.id));
    let control_label = if h.control == "private" {
      "Private HBCU"
    } else {
      "Public HBCU"
    };
    Community {
      id: h.id.clone(),
      name: h.yard_label.clone(),
      school: h.school.clone(),
      location: format!("{}, {}", h.city, h.state),
      description: format!(
        "{} — {} · est. {} · {}",
        h.short_name, control_label, h.founded, h.state
      ),
      members,
      color,
      pack_active: active,
      purchase_count: count,
      pack_id: if active {
        h.id.clone()
      } else {
        String::new()
      },
      control: h.control.clone(),
      state: h.state.clone(),
      founded: h.founded,
      short_name: h.short_name.clone(),
    }
  }

  pub fn list_hbcus(
    &self,
    query: Option<&str>,
    state: Option<&str>,
    control: Option<&str>,
  ) -> Result<Vec<HbcuRow>> {
    // ~100 rows — load all, filter in process (simple + reliable on Turso facade)
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, school, short_name, city, state, founded, control, yard_label
       FROM hbcus ORDER BY school ASC",
    )?;
    let rows = stmt.query_map((), |row| {
      Ok(HbcuRow {
        id: row.get(0)?,
        school: row.get(1)?,
        short_name: row.get(2)?,
        city: row.get(3)?,
        state: row.get(4)?,
        founded: row.get(5)?,
        control: row.get(6)?,
        yard_label: row.get(7)?,
      })
    })?;
    let mut out = Vec::new();
    for r in rows {
      out.push(r?);
    }
    drop(stmt);
    drop(conn);

    let state_f = state
      .map(|s| s.trim().to_uppercase())
      .filter(|s| !s.is_empty() && s != "ALL");
    let control_f = control
      .map(|c| c.trim().to_lowercase())
      .filter(|c| c == "public" || c == "private");
    let q = query
      .map(|s| s.trim().to_lowercase())
      .filter(|s| !s.is_empty());

    out.retain(|h| {
      if let Some(ref st) = state_f {
        if h.state.to_uppercase() != *st {
          return false;
        }
      }
      if let Some(ref c) = control_f {
        if h.control != *c {
          return false;
        }
      }
      if let Some(ref qq) = q {
        let hay = format!(
          "{} {} {} {} {} {}",
          h.id, h.school, h.short_name, h.city, h.state, h.yard_label
        )
        .to_lowercase();
        if !hay.contains(qq.as_str()) {
          return false;
        }
      }
      true
    });
    Ok(out)
  }

  pub fn get_hbcu(&self, id: &str) -> Result<Option<HbcuRow>> {
    let id = id.trim().to_lowercase();
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, school, short_name, city, state, founded, control, yard_label FROM hbcus WHERE id = ?1",
    )?;
    let mut rows = stmt.query_map(params![id], |row| {
      Ok(HbcuRow {
        id: row.get(0)?,
        school: row.get(1)?,
        short_name: row.get(2)?,
        city: row.get(3)?,
        state: row.get(4)?,
        founded: row.get(5)?,
        control: row.get(6)?,
        yard_label: row.get(7)?,
      })
    })?;
    match rows.next() {
      Some(Ok(r)) => Ok(Some(r)),
      Some(Err(e)) => Err(e),
      None => Ok(None),
    }
  }

  pub fn hbcu_exists(&self, id: &str) -> Result<bool> {
    Ok(self.get_hbcu(id)?.is_some())
  }

  pub fn count_hbcus(&self) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    conn.query_row("SELECT COUNT(*) FROM hbcus", (), |r| r.get(0))
  }

  pub fn count_yard_members(&self, community_id: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    conn.query_row(
      "SELECT COUNT(*) FROM yard_memberships WHERE community_id = ?1",
      params![community_id],
      |r| r.get(0),
    )
  }

  pub fn create_channel(&self, community_id: &str, id: &str, name: &str, description: &str) -> Result<Channel> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT OR IGNORE INTO channels (id, community_id, name, description) VALUES (?1, ?2, ?3, ?4)",
      params![id, community_id, name, description],
    )?;
    Ok(Channel {
      id: id.to_string(),
      community_id: community_id.to_string(),
      name: name.to_string(),
      description: description.to_string(),
    })
  }

  pub fn list_channels(&self, community_id: &str) -> Vec<Channel> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = match conn.prepare("SELECT id, community_id, name, description FROM channels WHERE community_id = ?1 ORDER BY created_at, id") {
      Ok(s) => s,
      Err(_) => return self.seed_channels_for_community(community_id),
    };
    let rows = match stmt.query_map(params![community_id], |row| {
      Ok(Channel {
        id: row.get(0)?,
        community_id: row.get(1)?,
        name: row.get(2)?,
        description: row.get(3)?,
      })
    }) {
      Ok(r) => r,
      Err(_) => return self.seed_channels_for_community(community_id),
    };
    let mut chs: Vec<Channel> = rows.filter_map(|r| r.ok()).collect();
    if chs.is_empty() {
      chs = self.seed_channels_for_community(community_id);
      // seed into table for future
      for c in &chs {
        let _ = conn.execute(
          "INSERT OR IGNORE INTO channels (id, community_id, name, description) VALUES (?1, ?2, ?3, ?4)",
          params![c.id, c.community_id, c.name, c.description],
        );
      }
    }
    chs
  }

  fn seed_channels_for_community(&self, community_id: &str) -> Vec<Channel> {
    match community_id {
      "tsu" => vec![
        Channel { id: "general".into(), community_id: "tsu".into(), name: "#general".into(), description: "General discussion".into() },
        Channel { id: "events".into(), community_id: "tsu".into(), name: "#events".into(), description: "Campus events and parties".into() },
        Channel { id: "music".into(), community_id: "tsu".into(), name: "#music".into(), description: "DJ mixes and tunes".into() },
        Channel { id: "study".into(), community_id: "tsu".into(), name: "#study-hall".into(), description: "Study groups and academics".into() },
      ],
      "howard" => vec![
        Channel { id: "general".into(), community_id: "howard".into(), name: "#general".into(), description: "General discussion".into() },
        Channel { id: "events".into(), community_id: "howard".into(), name: "#events".into(), description: "Campus events".into() },
        Channel { id: "music".into(), community_id: "howard".into(), name: "#music".into(), description: "Music and mixes".into() },
      ],
      _ => vec![
        Channel { id: "general".into(), community_id: community_id.into(), name: "#general".into(), description: "General yard chat".into() },
        Channel { id: "events".into(), community_id: community_id.into(), name: "#events".into(), description: "Events".into() },
      ],
    }
  }

  // ─── Relay Event Methods ────────────────────────────────

  pub fn insert_relay_event(&self, event_id: &str, relay_url: &str, kind: i64, pubkey: &str, content: &str, tags: &str, created_at_unix: i64) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let changed = conn.execute(
      "INSERT OR IGNORE INTO relay_events (event_id, relay_url, kind, pubkey, content, tags, created_at_unix) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
      params![event_id, relay_url, kind, pubkey, content, tags, created_at_unix],
    )?;
    Ok(changed > 0)
  }

  /// Copy one verified kind-1 note into `posts`.
  ///
  /// Returns true only when a new feed row was inserted. A repeated event id,
  /// including the echo of a note this device already queued, leaves the feed
  /// at one row and still moves the yard cursor forward.
  pub fn materialize_kind1_note(
    &self,
    event_id: &str,
    pubkey: &str,
    content: &str,
    tags_json: &str,
    relay_url: &str,
    created_at_unix: i64,
  ) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    Self::materialize_kind1_on(
      &conn,
      event_id,
      pubkey,
      content,
      tags_json,
      relay_url,
      created_at_unix,
    )
  }

  /// Last Nostr `created_at` already accounted for in this yard's feed.
  /// Zero means this device has not written a kind-1 note for that yard yet.
  pub fn relay_feed_cursor(&self, town: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    Ok(conn
      .query_row(
        "SELECT last_created_at_unix FROM relay_feed_cursors WHERE town = ?1",
        params![town],
        |r| r.get(0),
      )
      .unwrap_or(0))
  }

  fn materialize_stored_kind1(conn: &Connection) -> Result<()> {
    let pending = {
      let mut stmt = conn.prepare(
        "SELECT event_id, pubkey, content, tags, relay_url, created_at_unix
         FROM relay_events
         WHERE kind = 1
           AND tags LIKE '%hbcu-town:%'
           AND event_id NOT IN (
             SELECT nostr_event_id FROM posts
             WHERE nostr_event_id IS NOT NULL AND nostr_event_id != ''
           )",
      )?;
      let rows = stmt.query_map((), |row| {
        Ok((
          row.get::<_, String>(0)?,
          row.get::<_, String>(1)?,
          row.get::<_, String>(2)?,
          row.get::<_, String>(3)?,
          row.get::<_, String>(4)?,
          row.get::<_, i64>(5)?,
        ))
      })?;
      let mut pending = Vec::new();
      for row in rows {
        pending.push(row?);
      }
      pending
    };
    for (event_id, pubkey, content, tags, relay_url, created_at_unix) in pending {
      let _ = Self::materialize_kind1_on(
        conn,
        &event_id,
        &pubkey,
        &content,
        &tags,
        &relay_url,
        created_at_unix,
      );
    }
    Ok(())
  }

  fn materialize_kind1_on(
    conn: &Connection,
    event_id: &str,
    pubkey: &str,
    content: &str,
    tags_json: &str,
    relay_url: &str,
    created_at_unix: i64,
  ) -> Result<bool> {
    if event_id.is_empty() || pubkey.is_empty() {
      return Ok(false);
    }
    let Some(town) = Self::hbcu_town_from_tags(tags_json) else {
      return Ok(false);
    };

    let tx = conn.unchecked_transaction()?;
    let already: i64 = tx.query_row(
      "SELECT COUNT(*) FROM posts WHERE nostr_event_id = ?1",
      params![event_id],
      |r| r.get(0),
    )?;
    if already > 0 {
      Self::advance_feed_cursor(&tx, &town, created_at_unix)?;
      tx.commit()?;
      return Ok(false);
    }

    let local_post_id: Option<i64> = tx
      .query_row(
        "SELECT local_post_id FROM nostr_outbox WHERE event_id = ?1",
        params![event_id],
        |r| r.get(0),
      )
      .ok();
    if let Some(post_id) = local_post_id {
      tx.execute(
        "UPDATE posts
         SET nostr_event_id = ?1, relay_url = ?2
         WHERE id = ?3 AND (nostr_event_id IS NULL OR nostr_event_id = '')",
        params![event_id, relay_url, post_id],
      )?;
      Self::advance_feed_cursor(&tx, &town, created_at_unix)?;
      tx.commit()?;
      return Ok(false);
    }

    let handle = match tx
      .query_row(
        "SELECT handle FROM users WHERE pubkey = ?1 AND pubkey != '' LIMIT 1",
        params![pubkey],
        |r| r.get::<_, String>(0),
      )
      .ok()
    {
      Some(handle) => handle,
      None => {
        let handle = Self::pick_remote_handle(&tx, pubkey)?;
        let display = pubkey.chars().take(8).collect::<String>();
        tx.execute(
          "INSERT INTO users (handle, display_name, pubkey, town, weix_bucks)
           VALUES (?1, ?2, ?3, ?4, 0)",
          params![handle, display, pubkey, town],
        )?;
        handle
      }
    };

    let created_at = unix_to_sqlite_utc(created_at_unix);
    let post_uid = format!("nostr:{event_id}");
    let inserted = tx.execute(
      "INSERT OR IGNORE INTO posts
        (post_uid, author_handle, content, town_tag, channel_id, media_blobs,
         nostr_event_id, relay_url, created_at)
       VALUES (?1, ?2, ?3, ?4, '', '[]', ?5, ?6, ?7)",
      params![post_uid, handle, content, town, event_id, relay_url, created_at],
    )?;
    Self::advance_feed_cursor(&tx, &town, created_at_unix)?;
    tx.commit()?;
    Ok(inserted > 0)
  }

  fn pick_remote_handle(tx: &crate::sqlite::Transaction<'_>, pubkey: &str) -> Result<String> {
    let hex: String = pubkey
      .chars()
      .filter(|c| c.is_ascii_hexdigit())
      .flat_map(|c| c.to_lowercase())
      .collect();
    let hex = if hex.len() < 8 {
      format!("{hex}remote00")
    } else {
      hex
    };
    let mut start = 0usize;
    loop {
      let end = (start + 20).min(hex.len());
      let candidate = format!("n{}", &hex[start..end]);
      let owner: Option<String> = tx
        .query_row(
          "SELECT pubkey FROM users WHERE handle = ?1",
          params![candidate],
          |r| r.get(0),
        )
        .ok();
      match owner {
        None => return Ok(candidate),
        Some(existing) if existing == pubkey => return Ok(candidate),
        Some(_) if end >= hex.len() => {
          return Err(crate::sqlite::Error::InvalidParameterName(
            "remote author handle is taken".into(),
          ));
        }
        Some(_) => start += 4,
      }
    }
  }

  fn advance_feed_cursor(
    tx: &crate::sqlite::Transaction<'_>,
    town: &str,
    created_at_unix: i64,
  ) -> Result<()> {
    if created_at_unix <= 0 {
      return Ok(());
    }
    tx.execute(
      "INSERT INTO relay_feed_cursors (town, last_created_at_unix) VALUES (?1, ?2)
       ON CONFLICT(town) DO UPDATE SET
         last_created_at_unix = MAX(relay_feed_cursors.last_created_at_unix, excluded.last_created_at_unix)",
      params![town, created_at_unix],
    )?;
    Ok(())
  }

  pub fn list_relay_events(&self, limit: i64, kind_filter: Option<i64>) -> Result<Vec<RelayEventRecord>> {
    let conn = self.conn.lock().unwrap();
    let (sql, has_kind) = if kind_filter.is_some() {
      ("SELECT id, event_id, relay_url, kind, pubkey, content, tags, created_at_unix, first_seen FROM relay_events WHERE kind = ?1 ORDER BY created_at_unix DESC LIMIT ?2", true)
    } else {
      ("SELECT id, event_id, relay_url, kind, pubkey, content, tags, created_at_unix, first_seen FROM relay_events ORDER BY created_at_unix DESC LIMIT ?1", false)
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = if has_kind {
      stmt.query_map(params![kind_filter.unwrap(), limit], Self::map_relay_event_row)?
    } else {
      stmt.query_map(params![limit], Self::map_relay_event_row)?
    };
    let mut events = Vec::new();
    for row in rows {
      events.push(row?);
    }
    Ok(events)
  }

  pub fn count_relay_events_since(&self, since_unix: i64) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    conn.query_row(
      "SELECT COUNT(*) FROM relay_events WHERE created_at_unix >= ?1",
      params![since_unix],
      |r| r.get(0),
    )
  }

  pub fn list_relay_events_by_pubkey(&self, pubkey: &str, limit: i64) -> Result<Vec<RelayEventRecord>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, event_id, relay_url, kind, pubkey, content, tags, created_at_unix, first_seen FROM relay_events WHERE pubkey = ?1 ORDER BY created_at_unix DESC LIMIT ?2"
    )?;
    let rows = stmt.query_map(params![pubkey, limit], Self::map_relay_event_row)?;
    let mut events = Vec::new();
    for row in rows {
      events.push(row?);
    }
    Ok(events)
  }

  /// List relay events with consensus validation status
  /// Returns events with additional consensus info: relay_count, consensus_valid
  pub fn list_relay_events_with_consensus(&self, limit: i64, kind_filter: Option<i64>, min_relays: usize) -> Result<Vec<serde_json::Value>> {
    let events = self.list_relay_events(limit, kind_filter)?;
    let mut results = Vec::new();
    for event in events {
      let (total, unique, agreement) = self.get_relay_consensus_stats(&event.event_id)?;
      let consensus_valid = self.validate_relay_consensus(&event.event_id, min_relays).unwrap_or(false);
      results.push(serde_json::json!({
        "id": event.id,
        "eventId": event.event_id,
        "relayUrl": event.relay_url,
        "kind": event.kind,
        "pubkey": event.pubkey,
        "content": event.content,
        "tags": event.tags,
        "createdAtUnix": event.created_at_unix,
        "firstSeen": event.first_seen,
        "consensus": {
          "totalSightings": total,
          "uniqueHashes": unique,
          "agreementPercent": agreement,
          "consensusValid": consensus_valid,
        }
      }));
    }
    Ok(results)
  }

  pub fn upsert_relay_connection(&self, url: &str, name: &str, town: &str, status: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO relay_connections (url, name, town, status, connected_at) VALUES (?1, ?2, ?3, ?4, datetime('now'))
       ON CONFLICT(url) DO UPDATE SET status = ?4, name = ?2, town = ?3, connected_at = datetime('now')",
      params![url, name, town, status],
    )?;
    Ok(())
  }

  pub fn list_relay_connections(&self) -> Result<Vec<RelayConnectionRecord>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, url, name, town, status, connected_at, created_at FROM relay_connections ORDER BY created_at DESC"
    )?;
    let rows = stmt.query_map((), |row| {
      Ok(RelayConnectionRecord {
        id: row.get(0)?,
        url: row.get(1)?,
        name: row.get(2)?,
        town: row.get(3)?,
        status: row.get(4)?,
        connected_at: row.get(5)?,
        created_at: row.get(6)?,
      })
    })?;
    let mut connections = Vec::new();
    for row in rows {
      connections.push(row?);
    }
    Ok(connections)
  }

  fn map_relay_event_row(row: &Row) -> Result<RelayEventRecord> {
    Ok(RelayEventRecord {
      id: row.get(0)?,
      event_id: row.get(1)?,
      relay_url: row.get(2)?,
      kind: row.get(3)?,
      pubkey: row.get(4)?,
      content: row.get(5)?,
      tags: row.get(6)?,
      created_at_unix: row.get(7)?,
      first_seen: row.get(8)?,
    })
  }

  pub fn update_post_nostr_meta(&self, post_id: i64, nostr_event_id: &str, relay_url: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE posts SET nostr_event_id = ?1, relay_url = ?2 WHERE id = ?3",
      params![nostr_event_id, relay_url, post_id],
    )?;
    Ok(())
  }

  pub fn list_combined_feed(&self, town: Option<&str>, _current_user: Option<&str>) -> Result<Vec<CrossTownEvent>> {
    const MIN_RELAYS: usize = 2;

    let town_filter = if let Some(t) = town {
      format!("%hbcu-town:{}%", t)
    } else {
      "%hbcu-town%".to_string()
    };

    let events: Vec<CrossTownEvent> = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare(
        "SELECT 'relay_' || id as id, event_id, pubkey, content, tags, relay_url, created_at_unix
         FROM relay_events
         WHERE kind = 1
           AND tags LIKE ?1
         ORDER BY created_at_unix DESC
         LIMIT 100"
      )?;
      let rows = stmt.query_map(params![&town_filter], |row| {
        let tags_json: String = row.get::<_, String>(4).unwrap_or_default();
        let town_tag = Self::extract_town_tag(&tags_json);
        let created_at = chrono::DateTime::from_timestamp(row.get::<_, i64>(6).unwrap_or(0), 0)
          .map(|dt| dt.to_rfc3339())
          .unwrap_or_default();
        Ok(CrossTownEvent {
          id: row.get(0)?,
          event_id: row.get(1)?,
          pubkey: row.get(2)?,
          content: row.get(3)?,
          town_tag,
          relay_url: row.get(5)?,
          created_at_unix: row.get(6)?,
          created_at,
          consensus_valid: false,
          consensus_agreement: 0.0,
          malicious_score: 0.0,
          risk_level: "low".to_string(),
        })
      })?;
      let mut events = Vec::new();
      for row in rows {
        events.push(row?);
      }
      events
    };

    let mut filtered = Vec::new();
    for mut event in events {
      let consensus_valid = self
        .validate_relay_consensus(&event.event_id, MIN_RELAYS)
        .unwrap_or(false);
      if !consensus_valid {
        continue;
      }
      let (_, _, agreement) = self
        .get_relay_consensus_stats(&event.event_id)
        .unwrap_or((0, 0, 0.0));
      event.consensus_valid = true;
      event.consensus_agreement = agreement;
      if let Ok(Some(user)) = self.get_user_by_pubkey(&event.pubkey) {
        let mal: f64 = {
          let conn = self.conn.lock().unwrap();
          conn.query_row(
            "SELECT overall_score FROM malicious_intent_scores WHERE handle = ?1",
            params![user.handle],
            |r| r.get(0),
          )
          .unwrap_or(0.0)
        };
        event.malicious_score = mal;
        event.risk_level = Self::risk_level_from_score(mal);
      }
      filtered.push(event);
    }

    Ok(filtered)
  }

  pub fn list_relay_events_by_kind_and_pubkey(&self, kind: i64, pubkey: &str, limit: i64) -> Result<Vec<RelayEventRecord>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, event_id, relay_url, kind, pubkey, content, tags, created_at_unix, first_seen
       FROM relay_events WHERE kind = ?1 AND pubkey = ?2
       ORDER BY created_at_unix DESC LIMIT ?3"
    )?;
    let rows = stmt.query_map(params![kind, pubkey, limit], Self::map_relay_event_row)?;
    let mut events = Vec::new();
    for row in rows {
      events.push(row?);
    }
    Ok(events)
  }

  pub fn get_relay_list_from_tags(&self, pubkey: &str) -> Vec<String> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT tags FROM relay_events WHERE kind = 10002 AND pubkey = ?1 ORDER BY created_at_unix DESC LIMIT 1"
    ).unwrap();
    let mut rows = stmt.query(params![pubkey]).unwrap();
    if let Some(row) = rows.next().unwrap() {
      let tags_json: String = row.get::<_, String>(0).unwrap_or_default();
      let tags: Vec<Vec<String>> = serde_json::from_str(&tags_json).unwrap_or_default();
      tags.into_iter()
        .filter(|t| t.len() >= 2 && t[0] == "r")
        .map(|t| t[1].clone())
        .collect()
    } else {
      vec![]
    }
  }

  fn extract_town_tag(tags_json: &str) -> String {
    if let Ok(tags) = serde_json::from_str::<Vec<Vec<String>>>(tags_json) {
      for tag in &tags {
        if tag.len() >= 2 && tag[0] == "t" {
          let val = &tag[1];
          if val.starts_with("hbcu-town:") {
            return val["hbcu-town:".len()..].to_string();
          }
          return val.clone();
        }
      }
    }
    String::new()
  }

  fn hbcu_town_from_tags(tags_json: &str) -> Option<String> {
    if let Ok(tags) = serde_json::from_str::<Vec<Vec<String>>>(tags_json) {
      for tag in &tags {
        if tag.len() >= 2 && tag[0] == "t" {
          let val = &tag[1];
          if val.starts_with("hbcu-town:") && val.len() > "hbcu-town:".len() {
            return Some(val["hbcu-town:".len()..].to_string());
          }
        }
      }
    }
    None
  }

  /// Social kinds must carry `t:hbcu-town:<id>`; town relays may reject foreign towns.
  pub fn validate_relay_event_tags(&self, kind: i64, tags_json: &str, relay_town: Option<&str>) -> bool {
    const SOCIAL_KINDS: &[i64] = &[1, 6, 7];
    if !SOCIAL_KINDS.contains(&kind) {
      return true;
    }
    let town = match Self::hbcu_town_from_tags(tags_json) {
      Some(t) => t,
      None => return false,
    };
    if let Some(rt) = relay_town {
      if !rt.is_empty() && town != rt {
        return false;
      }
    }
    true
  }

  pub fn get_relay_town_by_url(&self, url: &str) -> Result<Option<String>> {
    let conn = self.conn.lock().unwrap();
    let town: Option<String> = conn
      .query_row(
        "SELECT town FROM relay_connections WHERE url = ?1",
        params![url],
        |r| r.get(0),
      )
      .ok();
    Ok(town.filter(|t| !t.is_empty()))
  }

  pub fn get_user_posts(&self, handle: &str, current_user: Option<&str>) -> Result<Vec<Post>> {
    let mut posts = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare(
      "SELECT p.id, p.author_handle, u.display_name, u.avatar_url, p.content, p.town_tag, p.channel_id,
              p.replies_count, p.reposts_count, p.likes_count,
              CASE WHEN l.id IS NOT NULL THEN 1 ELSE 0 END as liked,
              p.media_blobs, COALESCE(p.nostr_event_id, ''), COALESCE(p.relay_url, ''), p.created_at
       FROM posts p
       JOIN users u ON u.handle = p.author_handle
       LEFT JOIN likes l ON l.post_id = p.id AND l.user_handle = ?2
       WHERE p.author_handle = ?1
       ORDER BY p.created_at DESC"
    )?;
    let rows = stmt.query_map(params![handle, current_user.unwrap_or("")], |row| {
      Ok(Post {
        id: row.get(0)?,
        author_handle: row.get(1)?,
        author_display_name: row.get(2)?,
        author_avatar_url: row.get(3)?,
        content: row.get(4)?,
        town_tag: row.get(5)?,
        channel_id: row.get(6).unwrap_or_default(),
        replies_count: row.get(7)?,
        reposts_count: row.get(8)?,
        likes_count: row.get(9)?,
        liked: row.get::<_, i64>(10)? != 0,
        reposted: false,
        media_blobs: serde_json::from_str(&row.get::<_, String>(11).unwrap_or_default()).unwrap_or_default(),
        nostr_event_id: row.get::<_, String>(12).unwrap_or_default(),
        relay_url: row.get::<_, String>(13).unwrap_or_default(),
        created_at: row.get(14)?,
        engagement_quality: 1.0,
        malicious_score: 0.0,
        risk_level: "low".to_string(),
          sync_source: "local".to_string(),
      })
    })?;
      let mut posts = Vec::new();
      for row in rows {
        posts.push(row?);
      }
      posts
    };
    self.enrich_posts_security(&mut posts);
    Ok(posts)
  }

  pub fn get_trending_feed(&self, current_user: Option<&str>) -> Result<Vec<Post>> {
    Ok(self
      .list_posts(None, current_user, Some(DEFAULT_POST_PAGE_SIZE), None)?
      .posts)
  }

  pub fn list_posts_for_channel(&self, channel_id: &str, current_user: Option<&str>) -> Result<Vec<Post>> {
    let sql = "SELECT p.id, p.author_handle, u.display_name, u.avatar_url, p.content, p.town_tag, p.channel_id,
              p.replies_count, p.reposts_count, p.likes_count,
              CASE WHEN l.id IS NOT NULL THEN 1 ELSE 0 END as liked,
              p.media_blobs, COALESCE(p.nostr_event_id, ''), COALESCE(p.relay_url, ''), p.created_at
       FROM posts p
       JOIN users u ON u.handle = p.author_handle
       LEFT JOIN likes l ON l.post_id = p.id AND l.user_handle = ?2
       WHERE p.channel_id = ?1
       ORDER BY p.created_at DESC";

    fn parse_media_blobs(json: &str) -> Vec<String> {
      serde_json::from_str(json).unwrap_or_default()
    }

    let mut posts = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare(sql)?;
      let rows = stmt.query_map(params![channel_id, current_user.unwrap_or("")], |row| {
        Ok(Post {
          id: row.get(0)?,
          author_handle: row.get(1)?,
          author_display_name: row.get(2)?,
          author_avatar_url: row.get(3)?,
          content: row.get(4)?,
          town_tag: row.get(5)?,
          channel_id: row.get(6).unwrap_or_default(),
          replies_count: row.get(7)?,
          reposts_count: row.get(8)?,
          likes_count: row.get(9)?,
          liked: row.get::<_, i64>(10)? != 0,
          reposted: false,
          media_blobs: parse_media_blobs(&row.get::<_, String>(11).unwrap_or_default()),
          nostr_event_id: row.get::<_, String>(12).unwrap_or_default(),
          relay_url: row.get::<_, String>(13).unwrap_or_default(),
          created_at: row.get(14)?,
          engagement_quality: 1.0,
          malicious_score: 0.0,
          risk_level: "low".to_string(),
          sync_source: "local".to_string(),
        })
      })?;
      let mut posts = Vec::new();
      for row in rows {
        posts.push(row?);
      }
      posts
    };
    self.enrich_posts_security(&mut posts);
    Ok(posts)
  }

  // ─── Blob Pinning ─────────────────────────────────────

  pub fn increment_blob_access(&self, hash: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO blob_pins (hash, pinned_by, access_count) VALUES (?1, 'system', 1)
       ON CONFLICT(hash, pinned_by) DO UPDATE SET
       access_count = access_count + 1,
       last_accessed = datetime('now')",
      params![hash],
    )?;
    let count: i64 = conn.query_row(
      "SELECT access_count FROM blob_pins WHERE hash = ?1 AND pinned_by = 'system'",
      params![hash],
      |r| r.get(0),
    )?;
    Ok(count)
  }

  pub fn should_pin(&self, hash: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COALESCE(access_count, 0) FROM blob_pins WHERE hash = ?1 AND pinned_by = 'system'",
      params![hash],
      |r| r.get(0),
    ).unwrap_or(0);
    Ok(count > 10)
  }

  pub fn pin_blob(&self, hash: &str, pinned_by: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let changed = conn.execute(
      "INSERT INTO blob_pins (hash, pinned_by, access_count) VALUES (?1, ?2, 0)
       ON CONFLICT(hash, pinned_by) DO NOTHING",
      params![hash, pinned_by],
    )?;
    Ok(changed > 0)
  }

  pub fn is_pinned(&self, hash: &str, pinned_by: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM blob_pins WHERE hash = ?1 AND pinned_by = ?2",
      params![hash, pinned_by],
      |r| r.get(0),
    )?;
    Ok(count > 0)
  }

  pub fn list_pinned_blobs(&self, pinned_by: &str) -> Result<Vec<String>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT hash FROM blob_pins WHERE pinned_by = ?1 ORDER BY last_accessed DESC"
    )?;
    let rows = stmt.query_map(params![pinned_by], |row| {
      row.get::<_, String>(0)
    })?;
    let mut hashes = Vec::new();
    for row in rows {
      hashes.push(row?);
    }
    Ok(hashes)
  }

  // ─── Pin Serve Rewards ──────────────────────────────────

  pub fn record_pin_serve(&self, hash: &str, served_by: &str, served_to: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO pin_serves (hash, served_by, served_to) VALUES (?1, ?2, ?3)",
      params![hash, served_by, served_to],
    )?;
    Ok(())
  }

  pub fn count_serves_today(&self, served_by: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM pin_serves WHERE served_by = ?1 AND date(created_at) = date('now')",
      params![served_by],
      |r| r.get(0),
    )?;
    Ok(count)
  }

  pub fn count_serves_for_blob(&self, hash: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM pin_serves WHERE hash = ?1",
      params![hash],
      |r| r.get(0),
    )?;
    Ok(count)
  }

  // ─── Offline Cache ──────────────────────────────────────

  pub fn add_to_offline_cache(&self, hash: &str, cached_by: &str, content_type: &str, source: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let changed = conn.execute(
      "INSERT INTO offline_cache (hash, cached_by, content_type, source) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(hash, cached_by) DO NOTHING",
      params![hash, cached_by, content_type, source],
    )?;
    Ok(changed > 0)
  }

  pub fn remove_from_offline_cache(&self, hash: &str, cached_by: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let affected = conn.execute(
      "DELETE FROM offline_cache WHERE hash = ?1 AND cached_by = ?2",
      params![hash, cached_by],
    )?;
    Ok(affected > 0)
  }

  pub fn list_offline_cache(&self, cached_by: &str) -> Result<Vec<String>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT hash FROM offline_cache WHERE cached_by = ?1 ORDER BY created_at DESC"
    )?;
    let rows = stmt.query_map(params![cached_by], |row| {
      row.get::<_, String>(0)
    })?;
    let mut hashes = Vec::new();
    for row in rows {
      hashes.push(row?);
    }
    Ok(hashes)
  }

  pub fn is_cached_offline(&self, hash: &str, cached_by: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM offline_cache WHERE hash = ?1 AND cached_by = ?2",
      params![hash, cached_by],
      |r| r.get(0),
    )?;
    Ok(count > 0)
  }

  // ─── Cross-Device Sync ──────────────────────────────────

  pub fn get_user_media_hashes(&self, handle: &str) -> Result<Vec<String>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT DISTINCT b.hash FROM blobs b
       JOIN posts p ON p.author_handle = ?1
       WHERE b.uploader_handle = ?1
       UNION
       SELECT DISTINCT json_each.value FROM posts p, json_each(p.media_blobs)
       WHERE p.author_handle = ?1 AND json_each.value IS NOT NULL"
    )?;
    let rows = stmt.query_map(params![handle], |row| {
      row.get::<_, String>(0)
    })?;
    let mut hashes = Vec::new();
    for row in rows {
      hashes.push(row?);
    }
    Ok(hashes)
  }

  // ─── Node Role Management ───────────────────────────────

  pub fn set_node_role(&self, handle: &str, role: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET node_role = ?1 WHERE handle = ?2",
      params![role, handle],
    )?;
    Ok(())
  }

  pub fn get_node_role(&self, handle: &str) -> Result<String> {
    let conn = self.conn.lock().unwrap();
    let role: String = conn.query_row(
      "SELECT COALESCE(node_role, '') FROM users WHERE handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    Ok(role)
  }

  pub fn set_community_role(&self, community_id: &str, handle: &str, role: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT OR REPLACE INTO community_roles (community_id, handle, role) VALUES (?1, ?2, ?3)",
      params![community_id, handle, role],
    )?;
    Ok(())
  }

  pub fn get_community_role(&self, community_id: &str, handle: &str) -> Result<String> {
    let conn = self.conn.lock().unwrap();
    let role: String = conn.query_row(
      "SELECT COALESCE(role, 'Student') FROM community_roles WHERE community_id = ?1 AND handle = ?2",
      params![community_id, handle],
      |r| r.get(0),
    ).unwrap_or_else(|_| "Student".to_string());
    Ok(role)
  }

  pub fn list_community_roles(&self, community_id: &str) -> Result<Vec<CommunityRoleEntry>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT handle, role FROM community_roles WHERE community_id = ?1 ORDER BY role, handle"
    )?;
    let rows = stmt.query_map(params![community_id], |row| {
      Ok(CommunityRoleEntry {
        handle: row.get(0)?,
        role: row.get(1)?,
      })
    })?;
    let mut res = vec![];
    for r in rows {
      res.push(r?);
    }
    Ok(res)
  }

  pub fn toggle_follow(&self, follower: &str, followed: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    // Check if already following
    let exists: i64 = conn.query_row(
      "SELECT COUNT(1) FROM follows WHERE follower_handle = ?1 AND followed_handle = ?2",
      params![follower, followed],
      |r| r.get(0),
    ).unwrap_or(0);
    if exists > 0 {
      // Unfollow
      conn.execute(
        "DELETE FROM follows WHERE follower_handle = ?1 AND followed_handle = ?2",
        params![follower, followed],
      )?;
      // Update counts (best effort)
      let _ = conn.execute("UPDATE users SET following_count = MAX(0, following_count - 1) WHERE handle = ?1", params![follower]);
      let _ = conn.execute("UPDATE users SET followers_count = MAX(0, followers_count - 1) WHERE handle = ?1", params![followed]);
      Ok(false)
    } else {
      // Follow
      conn.execute(
        "INSERT OR IGNORE INTO follows (follower_handle, followed_handle) VALUES (?1, ?2)",
        params![follower, followed],
      )?;
      let _ = conn.execute("UPDATE users SET following_count = following_count + 1 WHERE handle = ?1", params![follower]);
      let _ = conn.execute("UPDATE users SET followers_count = followers_count + 1 WHERE handle = ?1", params![followed]);
      Ok(true)
    }
  }

  pub fn pubkey_for_handle(&self, handle: &str) -> Result<Option<String>> {
    let conn = self.conn.lock().unwrap();
    conn.query_row(
      "SELECT NULLIF(pubkey, '') FROM users WHERE lower(handle) = lower(?1)",
      params![handle],
      |row| row.get(0),
    )
    .optional()
  }

  pub fn is_following(&self, follower: &str, followed: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let value: i64 = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM follows WHERE lower(follower_handle) = lower(?1) AND lower(followed_handle) = lower(?2))",
        params![follower, followed],
        |r| r.get(0),
      )
      .map_err(crate::sqlite::Error::from)?;
    Ok(value != 0)
  }

  pub fn set_follow_state(&self, follower: &str, followed: &str, desired: bool) -> Result<bool> {
    if follower.eq_ignore_ascii_case(followed) {
      return Err(crate::sqlite::Error::InvalidParameterName(
        "You cannot follow yourself.".into(),
      ));
    }
    let conn = self.conn.lock().unwrap();
    let target_exists: bool = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM users WHERE lower(handle) = lower(?1))",
        params![followed],
        |r| r.get::<_, i64>(0).map(|value| value != 0),
      )
      .map_err(crate::sqlite::Error::from)?;
    if !target_exists {
      return Err(crate::sqlite::Error::QueryReturnedNoRows);
    }
    let canonical_followed: String = conn
      .query_row(
        "SELECT handle FROM users WHERE lower(handle) = lower(?1)",
        params![followed],
        |r| r.get(0),
      )?;
    let current: bool = conn
      .query_row(
        "SELECT EXISTS(SELECT 1 FROM follows WHERE lower(follower_handle) = lower(?1) AND lower(followed_handle) = lower(?2))",
        params![follower, canonical_followed],
        |r| r.get::<_, i64>(0).map(|value| value != 0),
      )
      .map_err(crate::sqlite::Error::from)?;
    if current == desired {
      return Ok(current);
    }
    if desired {
      conn.execute(
        "INSERT INTO follows (follower_handle, followed_handle) VALUES (?1, ?2)",
        params![follower, canonical_followed],
      )?;
      conn.execute(
        "UPDATE users SET following_count = following_count + 1 WHERE lower(handle) = lower(?1)",
        params![follower],
      )?;
      conn.execute(
        "UPDATE users SET followers_count = followers_count + 1 WHERE lower(handle) = lower(?1)",
        params![canonical_followed],
      )?;
    } else {
      conn.execute(
        "DELETE FROM follows WHERE lower(follower_handle) = lower(?1) AND lower(followed_handle) = lower(?2)",
        params![follower, canonical_followed],
      )?;
      conn.execute(
        "UPDATE users SET following_count = MAX(0, following_count - 1) WHERE lower(handle) = lower(?1)",
        params![follower],
      )?;
      conn.execute(
        "UPDATE users SET followers_count = MAX(0, followers_count - 1) WHERE lower(handle) = lower(?1)",
        params![canonical_followed],
      )?;
    }
    Ok(desired)
  }

  pub fn replace_hosted_follows(
    &self,
    follower_pubkey: &str,
    rows: &[HostedFollowing],
  ) -> Result<usize, String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "DELETE FROM hosted_following WHERE follower_pubkey = ?1",
      params![follower_pubkey],
    )
    .map_err(|e| e.to_string())?;
    let mut changed = 0usize;
    for row in rows {
      if row.target_pubkey.is_empty() || row.target_handle.is_empty() {
        continue;
      }
      conn.execute(
        "INSERT INTO hosted_following (follower_pubkey, target_pubkey, target_handle, desired_state, updated_at)
         VALUES (?1, ?2, ?3, 1, datetime('now'))
         ON CONFLICT(follower_pubkey, target_pubkey) DO UPDATE SET target_handle = excluded.target_handle, desired_state = 1, updated_at = datetime('now')",
        params![follower_pubkey, row.target_pubkey, row.target_handle],
      )
      .map_err(|e| e.to_string())?;
      changed += 1;
    }
    Ok(changed)
  }

  pub fn get_following_for(&self, follower: &str) -> Result<Vec<String>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT followed_handle FROM follows WHERE follower_handle = ?1 ORDER BY created_at DESC"
    )?;
    let rows = stmt.query_map(params![follower], |r| r.get(0))?;
    let mut values: Vec<String> = vec![];
    for row in rows {
      values.push(row?);
    }
    let follower_pubkey: Option<String> = conn
      .query_row(
        "SELECT NULLIF(pubkey, '') FROM users WHERE lower(handle) = lower(?1)",
        params![follower],
        |row| row.get(0),
      )
      .optional()?;
    if let Some(pubkey) = follower_pubkey {
      let mut hosted_stmt = conn.prepare(
        "SELECT target_handle FROM hosted_following WHERE follower_pubkey = ?1 AND desired_state = 1 AND target_handle != '' ORDER BY target_handle",
      )?;
      let hosted_rows = hosted_stmt.query_map(params![pubkey], |row| row.get::<_, String>(0))?;
      for row in hosted_rows {
        let handle: String = row?;
        if !values.iter().any(|value| value.eq_ignore_ascii_case(&handle)) {
          values.push(handle);
        }
      }
    }
    Ok(values)
  }

  fn seller_town_tag(&self, seller: &str) -> String {
    let conn = match self.conn.lock() {
      Ok(c) => c,
      Err(_) => return "tsu".to_string(),
    };
    conn
      .query_row(
        "SELECT town FROM users WHERE handle = ?1",
        params![seller],
        |row| row.get::<_, String>(0),
      )
      .unwrap_or_else(|_| "tsu".to_string())
  }

  pub fn create_marketplace_listing(
    &self,
    seller: &str,
    item_type: &str,
    item_ref: Option<&str>,
    price: i64,
    title: &str,
    description: Option<&str>,
    is_nft: bool,
    town_tag: Option<&str>,
    fulfillment_mode: Option<&str>,
    org_id: Option<&str>,
    org_split_bps: Option<i64>,
    delivery_hint: Option<&str>,
  ) -> Result<i64, AppError> {
    if !crate::escrow::is_valid_item_type(item_type) {
      return Err(AppError::Validation(format!(
        "Unknown item type: {item_type}"
      )));
    }
    let yard = town_tag
      .map(|s| s.trim().to_lowercase())
      .filter(|s| !s.is_empty())
      .unwrap_or_else(|| self.seller_town_tag(seller));
    let mode = fulfillment_mode
      .map(|s| s.trim().to_lowercase())
      .filter(|s| s == "escrow" || s == "instant")
      .unwrap_or_else(|| crate::escrow::default_fulfillment_mode(item_type).to_string());
    let split = org_split_bps.unwrap_or(0).clamp(0, 5000);
    let conn = self.conn.lock().unwrap();
    if let Some(oid) = org_id {
      let exists: i64 = conn
        .query_row(
          "SELECT COUNT(*) FROM connect_orgs WHERE id = ?1",
          params![oid],
          |r| r.get(0),
        )
        .map_err(AppError::from)?;
      if exists == 0 {
        return Err(AppError::Validation("Org not found".into()));
      }
    }
    conn
      .execute(
        "INSERT INTO marketplace_listings
          (seller_handle, item_type, item_ref, price, title, description, is_nft, town_tag,
           fulfillment_mode, org_id, org_split_bps, delivery_hint)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
          seller,
          item_type,
          item_ref,
          price,
          title,
          description,
          is_nft as i64,
          yard,
          mode,
          org_id,
          split,
          delivery_hint.unwrap_or("")
        ],
      )
      .map_err(AppError::from)?;
    Ok(conn.last_insert_rowid())
  }

  fn theme_id_from_item_ref(item_ref: &str) -> Option<i64> {
    match item_ref {
      "theme:classic" => Some(0),
      "theme:pro" => Some(1),
      "theme:vibrant" => Some(2),
      "theme:myyard" => Some(3),
      _ => None,
    }
  }

  fn merge_profile_layout_value(
    &self,
    handle: &str,
    patch: serde_json::Value,
  ) -> Result<(), AppError> {
    let current = self
      .get_user(handle)
      .map_err(AppError::from)?
      .ok_or_else(|| AppError::Validation("User not found".into()))?;
    let mut layout: serde_json::Value =
      serde_json::from_str(&current.profile_layout_json).unwrap_or_else(|_| {
        serde_json::json!({
          "modules": { "logosDeck": false, "bibleNlp": false },
          "logosDeck": { "setTitle": "Sermon set", "audioHash": null },
          "yardPackId": null
        })
      });
    if let (Some(base), Some(p)) = (layout.as_object_mut(), patch.as_object()) {
      for (k, v) in p {
        if k == "modules" || k == "logosDeck" {
          let sub = base
            .entry(k.clone())
            .or_insert_with(|| serde_json::json!({}));
          if let (Some(sub_obj), Some(v_obj)) = (sub.as_object_mut(), v.as_object()) {
            for (sk, sv) in v_obj {
              sub_obj.insert(sk.clone(), sv.clone());
            }
          }
        } else {
          base.insert(k.clone(), v.clone());
        }
      }
    }
    self.update_profile_layout(handle, &layout.to_string())
      .map_err(AppError::from)
  }

  /// Apply theme / Logos Deck / yard pack to buyer after Yard Sale purchase.
  pub fn apply_marketplace_purchase(
    &self,
    buyer: &str,
    item_type: &str,
    item_ref: Option<&str>,
  ) -> Result<serde_json::Value, AppError> {
    let mut applied = serde_json::json!({});

    match item_type {
      "theme" => {
        if let Some(ref_str) = item_ref {
          if let Some(yard_id) = ref_str.strip_prefix("theme:yard:") {
            if !yard_id.is_empty() {
              self.merge_profile_layout_value(
                buyer,
                serde_json::json!({ "yardPackId": yard_id }),
              )?;
              self.activate_community_yard_pack(yard_id, buyer)?;
              applied["yardPackId"] = serde_json::json!(yard_id);
              applied["communityYardPack"] = serde_json::json!(yard_id);
              applied["communitySkinLive"] = serde_json::json!(true);
            }
          } else if let Some(theme_id) = Self::theme_id_from_item_ref(ref_str) {
            let music = self
              .get_user(buyer)?
              .map(|u| u.music_hash)
              .unwrap_or_default();
            self.update_profile_customization(buyer, theme_id, &music)?;
            let theme_name = match theme_id {
              1 => "pro",
              2 => "vibrant",
              3 => "myyard",
              _ => "classic",
            };
            applied["theme"] = serde_json::json!(theme_name);
          }
        }
      }
      "logos-deck" => {
        let mut logos_patch = serde_json::json!({
          "modules": { "logosDeck": true },
          "logosDeck": { "setTitle": "Purchased Logos Deck set" }
        });
        if let Some(hash) = item_ref.filter(|h| !h.is_empty() && *h != "__none__") {
          logos_patch["logosDeck"]["audioHash"] = serde_json::json!(hash);
          applied["audioHash"] = serde_json::json!(hash);
        }
        self.merge_profile_layout_value(buyer, logos_patch)?;
        applied["logosDeck"] = serde_json::json!(true);
      }
      _ => {}
    }

    Ok(applied)
  }

  pub fn list_marketplace(&self) -> Result<Vec<serde_json::Value>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT l.id, l.seller_handle, l.item_type, l.item_ref, l.price, l.title, l.description,
              l.is_nft, l.sold_to, l.created_at, l.nft_mint, l.payment_tx,
              COALESCE(l.town_tag, 'tsu'),
              COALESCE(l.fulfillment_mode, 'instant'), l.org_id, COALESCE(l.org_split_bps, 0),
              COALESCE(l.delivery_hint, ''), o.name
       FROM marketplace_listings l
       LEFT JOIN connect_orgs o ON o.id = l.org_id
       WHERE l.sold_to IS NULL
       ORDER BY l.created_at DESC",
    )?;
    let rows = stmt.query_map((), |row| {
      Ok(serde_json::json!({
        "id": row.get::<_, i64>(0)?,
        "sellerHandle": row.get::<_, String>(1)?,
        "itemType": row.get::<_, String>(2)?,
        "itemRef": row.get::<_, Option<String>>(3)?,
        "price": row.get::<_, i64>(4)?,
        "title": row.get::<_, String>(5)?,
        "description": row.get::<_, Option<String>>(6)?,
        "isNft": row.get::<_, i64>(7)? == 1,
        "soldTo": row.get::<_, Option<String>>(8)?,
        "createdAt": row.get::<_, String>(9)?,
        "nftMint": row.get::<_, Option<String>>(10)?,
        "paymentTx": row.get::<_, Option<String>>(11)?,
        "townTag": row.get::<_, String>(12)?,
        "fulfillmentMode": row.get::<_, String>(13)?,
        "orgId": row.get::<_, Option<String>>(14)?,
        "orgSplitBps": row.get::<_, i64>(15)?,
        "deliveryHint": row.get::<_, String>(16)?,
        "orgName": row.get::<_, Option<String>>(17)?,
      }))
    })?;
    let mut res = vec![];
    for r in rows {
      res.push(r?);
    }
    Ok(res)
  }

  pub fn record_nft_mint(
    &self,
    owner: &str,
    mint_address: &str,
    metadata_address: Option<&str>,
    item_type: &str,
    item_ref: Option<&str>,
    title: &str,
    tx_signature: &str,
    metadata_uri: Option<&str>,
  ) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO nft_mints (owner_handle, mint_address, metadata_address, item_type, item_ref, title, tx_signature, metadata_uri) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
      params![owner, mint_address, metadata_address, item_type, item_ref, title, tx_signature, metadata_uri],
    )?;
    Ok(conn.last_insert_rowid())
  }

  pub fn set_listing_nft_mint(&self, listing_id: i64, nft_mint: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE marketplace_listings SET nft_mint = ?1 WHERE id = ?2",
      params![nft_mint, listing_id],
    )?;
    Ok(())
  }

  pub fn community_has_owner(&self, community_id: &str) -> Result<bool> {
    let roles = self.list_community_roles(community_id)?;
    Ok(roles.iter().any(|e| e.role == "Admin"))
  }

  pub fn transfer_nft_ownership(&self, mint_address: &str, new_owner: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let updated = conn.execute(
      "UPDATE nft_mints SET owner_handle = ?1 WHERE mint_address = ?2",
      params![new_owner, mint_address],
    )?;
    Ok(updated > 0)
  }

  pub fn get_nft_mint_owner(&self, mint_address: &str) -> Result<Option<String>> {
    let conn = self.conn.lock().unwrap();
    conn.query_row(
      "SELECT owner_handle FROM nft_mints WHERE mint_address = ?1",
      params![mint_address],
      |r| r.get(0),
    )
    .optional()
    .map_err(Into::into)
  }

  pub fn list_nft_mints_for_owner(&self, owner: &str) -> Result<Vec<serde_json::Value>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT mint_address, metadata_address, item_type, item_ref, title, tx_signature, metadata_uri, created_at
       FROM nft_mints WHERE owner_handle = ?1 ORDER BY created_at DESC",
    )?;
    let rows = stmt.query_map(params![owner], |row| {
      Ok(serde_json::json!({
        "mintAddress": row.get::<_, String>(0)?,
        "metadataAddress": row.get::<_, Option<String>>(1)?,
        "itemType": row.get::<_, String>(2)?,
        "itemRef": row.get::<_, Option<String>>(3)?,
        "title": row.get::<_, String>(4)?,
        "txSignature": row.get::<_, String>(5)?,
        "metadataUri": row.get::<_, Option<String>>(6)?,
        "createdAt": row.get::<_, String>(7)?,
      }))
    })?;
    let mut out = Vec::new();
    for row in rows {
      out.push(row?);
    }
    Ok(out)
  }

  fn complete_nft_purchase_transfer(
    &self,
    nft_mint: Option<&str>,
    buyer: &str,
    seller: &str,
  ) -> Option<serde_json::Value> {
    let mint = nft_mint.filter(|m| !m.is_empty())?;
    match self.transfer_nft_ownership(mint, buyer) {
      Ok(true) => Some(serde_json::json!({
        "mintAddress": mint,
        "ownerHandle": buyer,
        "previousOwner": seller,
        "onChain": false,
      })),
      Ok(false) => None,
      Err(e) => {
        eprintln!("transfer_nft_ownership: {e}");
        None
      }
    }
  }

  pub fn get_marketplace_listing_price(&self, id: i64) -> Result<Option<(i64, String, bool)>> {
    let conn = self.conn.lock().unwrap();
    conn.query_row(
      "SELECT price, seller_handle, sold_to IS NOT NULL FROM marketplace_listings WHERE id = ?1",
      params![id],
      |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? == 1)),
    )
    .optional()
    .map_err(Into::into)
  }

  pub fn ensure_burn_tx_unused(&self, burn_tx_signature: &str) -> Result<(), AppError> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM marketplace_listings WHERE payment_tx = ?1",
        params![burn_tx_signature],
        |r| r.get(0),
      )
      .map_err(AppError::from)?;
    if count > 0 {
      return Err(AppError::Validation(
        "Burn transaction already used for a purchase".into(),
      ));
    }
    Ok(())
  }

  pub fn buy_marketplace_listing_bkspc(
    &self,
    id: i64,
    buyer: &str,
    burn_tx_signature: &str,
  ) -> Result<serde_json::Value, AppError> {
    self.ensure_burn_tx_unused(burn_tx_signature)?;

    let conn = self.conn.lock().unwrap();
    let listing = conn
      .query_row(
        "SELECT seller_handle, price, item_type, item_ref, is_nft, sold_to, nft_mint FROM marketplace_listings WHERE id = ?1",
        params![id],
        |r| {
          Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, Option<String>>(3)?,
            r.get::<_, i64>(4)? == 1,
            r.get::<_, Option<String>>(5)?,
            r.get::<_, Option<String>>(6)?,
          ))
        },
      )
      .optional()
      .map_err(AppError::from)?;

    let Some((seller, price, item_type, item_ref, is_nft, sold_to, nft_mint)) = listing else {
      return Err(AppError::Validation("Listing not found".into()));
    };
    if sold_to.is_some() {
      return Err(AppError::Validation("Listing already sold".into()));
    }
    if seller == buyer {
      return Err(AppError::Validation("Cannot buy your own listing".into()));
    }

    let fee = calc_platform_fee(price, MARKETPLACE_PLATFORM_FEE_BPS);
    let net = price - fee;
    if net <= 0 {
      return Err(AppError::Validation(
        "Amount too small after platform fee".into(),
      ));
    }

    let tx = conn.unchecked_transaction().map_err(AppError::from)?;
    tx.execute(
      "UPDATE users SET weix_bucks = weix_bucks + ?1 WHERE handle = ?2",
      params![net, seller],
    )
    .map_err(AppError::from)?;
    tx.execute(
      "INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
       SELECT ?1, 'earn', ?2, ?3, weix_bucks FROM users WHERE handle = ?1",
      params![
        seller,
        net,
        format!("BKSPC marketplace sale ({burn_tx_signature})"),
      ],
    )
    .map_err(AppError::from)?;
    tx.execute(
      "INSERT INTO wallet_tx (user_handle, tx_type, amount, description, balance_after)
       SELECT ?1, 'spend', 0, ?2, weix_bucks FROM users WHERE handle = ?1",
      params![
        buyer,
        format!("BKSPC marketplace purchase — {price} WB equivalent burned on-chain ({burn_tx_signature})"),
      ],
    )
    .map_err(AppError::from)?;
    let updated = tx
      .execute(
        "UPDATE marketplace_listings SET sold_to = ?1, payment_tx = ?2 WHERE id = ?3 AND sold_to IS NULL",
        params![buyer, burn_tx_signature, id],
      )
      .map_err(AppError::from)?;
    if updated == 0 {
      return Err(AppError::Validation("Listing already sold".into()));
    }
    tx.commit().map_err(AppError::from)?;
    drop(conn);

    let nft_transferred =
      self.complete_nft_purchase_transfer(nft_mint.as_deref(), buyer, &seller);

    let mut applied = self
      .apply_marketplace_purchase(buyer, &item_type, item_ref.as_deref())
      .unwrap_or_else(|e| {
        eprintln!("apply_marketplace_purchase: {e}");
        serde_json::json!({})
      });
    if let Some(ref nft) = nft_transferred {
      if let Some(obj) = applied.as_object_mut() {
        obj.insert("nftTransferred".to_string(), nft.clone());
      }
    }

    Ok(serde_json::json!({
      "id": id,
      "itemType": item_type,
      "itemRef": item_ref,
      "isNft": is_nft,
      "seller": seller,
      "price": price,
      "paymentMethod": "bkspc_burn",
      "burnTx": burn_tx_signature,
      "sellerNetWb": net,
      "nftTransferred": nft_transferred,
      "applied": applied,
    }))
  }

  pub fn buy_marketplace_listing(&self, id: i64, buyer: &str) -> Result<serde_json::Value, AppError> {
    let mode = {
      let conn = self.conn.lock().unwrap();
      conn
        .query_row(
          "SELECT COALESCE(fulfillment_mode, 'instant'), sold_to FROM marketplace_listings WHERE id = ?1",
          params![id],
          |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)),
        )
        .optional()
        .map_err(AppError::from)?
    };
    let Some((mode, sold_to)) = mode else {
      return Err(AppError::Validation("Listing not found".into()));
    };
    if sold_to.is_some() {
      return Err(AppError::Validation("Listing already sold".into()));
    }
    if mode == "escrow" {
      let conn = self.conn.lock().unwrap();
      return crate::escrow::fund_escrow(&conn, id, buyer);
    }

    let meta = {
      let conn = self.conn.lock().unwrap();
      conn
        .query_row(
          "SELECT seller_handle, price, item_type, item_ref, is_nft, sold_to, nft_mint FROM marketplace_listings WHERE id = ?1",
          params![id],
          |r| {
            Ok((
              r.get::<_, String>(0)?,
              r.get::<_, i64>(1)?,
              r.get::<_, String>(2)?,
              r.get::<_, Option<String>>(3)?,
              r.get::<_, i64>(4)? == 1,
              r.get::<_, Option<String>>(5)?,
              r.get::<_, Option<String>>(6)?,
            ))
          },
        )
        .optional()
        .map_err(AppError::from)?
    };

    let Some((seller, price, item_type, item_ref, is_nft, sold_to, nft_mint)) = meta else {
      return Err(AppError::Validation("Listing not found".into()));
    };
    if sold_to.is_some() {
      return Err(AppError::Validation("Listing already sold".into()));
    }
    if seller == buyer {
      return Err(AppError::Validation("Cannot buy your own listing".into()));
    }

    self
      .transfer_weixbucks(buyer, &seller, price, MARKETPLACE_PLATFORM_FEE_BPS)
      .map_err(AppError::from)?;

    let conn = self.conn.lock().unwrap();
    let updated = conn
      .execute(
        "UPDATE marketplace_listings SET sold_to = ?1 WHERE id = ?2 AND sold_to IS NULL",
        params![buyer, id],
      )
      .map_err(AppError::from)?;
    if updated == 0 {
      return Err(AppError::Validation("Listing already sold".into()));
    }
    drop(conn);

    let nft_transferred =
      self.complete_nft_purchase_transfer(nft_mint.as_deref(), buyer, &seller);

    let mut applied = self
      .apply_marketplace_purchase(buyer, &item_type, item_ref.as_deref())
      .unwrap_or_else(|e| {
        eprintln!("apply_marketplace_purchase: {e}");
        serde_json::json!({})
      });
    if let Some(ref nft) = nft_transferred {
      if let Some(obj) = applied.as_object_mut() {
        obj.insert("nftTransferred".to_string(), nft.clone());
      }
    }

    Ok(serde_json::json!({
      "id": id,
      "itemType": item_type,
      "itemRef": item_ref,
      "isNft": is_nft,
      "seller": seller,
      "price": price,
      "fulfillmentMode": "instant",
      "nftTransferred": nft_transferred,
      "applied": applied,
    }))
  }

  pub fn escrow_mark_delivered(
    &self,
    escrow_id: i64,
    seller: &str,
    delivery_ref: &str,
    delivery_note: Option<&str>,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::escrow::mark_delivered(&conn, escrow_id, seller, delivery_ref, delivery_note)
  }

  pub fn escrow_confirm_release(
    &self,
    escrow_id: i64,
    buyer: &str,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    let result = crate::escrow::confirm_release(&conn, escrow_id, buyer)?;
    drop(conn);

    // Apply digital goods (theme etc.) if listing type needs it — for fashion types no-op.
    if let Some(listing_id) = result.get("escrowId").and_then(|v| v.as_i64()) {
      let _ = listing_id;
    }
    // Re-fetch listing to apply purchase side-effects for theme/logos after release
    if let Ok(Some(esc)) = self.escrow_get(result["escrowId"].as_i64().unwrap_or(0)) {
      let applied = self
        .apply_marketplace_purchase(buyer, &esc.item_type, None)
        .unwrap_or_else(|_| serde_json::json!({}));
      let mut out = result;
      if let Some(obj) = out.as_object_mut() {
        obj.insert("applied".into(), applied);
      }
      return Ok(out);
    }
    Ok(result)
  }

  pub fn escrow_open_dispute(
    &self,
    escrow_id: i64,
    actor: &str,
    reason: Option<&str>,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::escrow::open_dispute(&conn, escrow_id, actor, reason)
  }

  pub fn escrow_refund(
    &self,
    escrow_id: i64,
    actor: &str,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::escrow::refund_escrow(&conn, escrow_id, actor)
  }

  pub fn escrow_list_mine(&self, handle: &str) -> Result<Vec<crate::escrow::EscrowTrade>> {
    let conn = self.conn.lock().unwrap();
    crate::escrow::list_for_user(&conn, handle)
  }

  pub fn escrow_get(&self, escrow_id: i64) -> Result<Option<crate::escrow::EscrowTrade>> {
    let conn = self.conn.lock().unwrap();
    crate::escrow::get_escrow(&conn, escrow_id)
  }

  pub fn increment_relay_uptime(&self, handle: &str, hours: i64) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET relay_uptime_hours = relay_uptime_hours + ?1 WHERE handle = ?2",
      params![hours, handle],
    )?;
    Ok(())
  }

  // ─── Offline Queue ─────────────────────────────────────

  pub fn queue_offline_action(&self, action_type: &str, payload: &str, author_handle: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO offline_queue (action_type, payload, author_handle) VALUES (?1, ?2, ?3)",
      params![action_type, payload, author_handle],
    )?;
    Ok(conn.last_insert_rowid())
  }

  pub fn get_pending_offline_actions(&self, author_handle: &str) -> Result<Vec<(i64, String, String)>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT id, action_type, payload FROM offline_queue WHERE author_handle = ?1 AND synced = 0 ORDER BY created_at ASC"
    )?;
    let rows = stmt.query_map(params![author_handle], |row| {
      Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))
    })?;
    let mut actions = Vec::new();
    for row in rows {
      actions.push(row?);
    }
    Ok(actions)
  }

  pub fn mark_offline_action_synced(&self, id: i64) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE offline_queue SET synced = 1 WHERE id = ?1",
      params![id],
    )?;
    Ok(())
  }

  /// Mark synced only if the action belongs to `author_handle` (prevents cross-user queue tampering).
  pub fn mark_offline_action_synced_for_handle(&self, id: i64, author_handle: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    let affected = conn.execute(
      "UPDATE offline_queue SET synced = 1 WHERE id = ?1 AND author_handle = ?2",
      params![id, author_handle],
    )?;
    if affected == 0 {
      return Err(crate::sqlite::Error::ExecuteFailed(
        "Offline action not found or not owned by session".into(),
      ));
    }
    Ok(())
  }

  pub fn clear_synced_offline_actions(&self, author_handle: &str) -> Result<usize> {
    let conn = self.conn.lock().unwrap();
    let affected = conn.execute(
      "DELETE FROM offline_queue WHERE author_handle = ?1 AND synced = 1",
      params![author_handle],
    )?;
    Ok(affected)
  }

  pub fn count_pending_offline_actions(&self, author_handle: &str) -> Result<i64> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM offline_queue WHERE author_handle = ?1 AND synced = 0",
      params![author_handle],
      |r| r.get(0),
    )?;
    Ok(count)
  }

  /// Local row already produced by a partially applied queued action, if any.
  ///
  /// `flush_offline_queue` writes this the moment a `create_post` succeeds, so a
  /// retry after a crash or a later failure resumes the original post instead of
  /// inserting a second one.
  pub fn offline_action_result(&self, id: i64, author_handle: &str) -> Result<Option<String>> {
    let conn = self.conn.lock().unwrap();
    let result = conn.query_row(
      "SELECT result_ref FROM offline_queue WHERE id = ?1 AND author_handle = ?2",
      params![id, author_handle],
      |row| row.get::<_, String>(0),
    );
    match result {
      Ok(value) => Ok(if value.is_empty() { None } else { Some(value) }),
      Err(crate::sqlite::Error::QueryReturnedNoRows) => Ok(None),
      Err(e) => Err(e),
    }
  }

  /// Record the row a queued action produced (scoped to the owning handle).
  pub fn set_offline_action_result(
    &self,
    id: i64,
    author_handle: &str,
    result_ref: &str,
  ) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    let affected = conn.execute(
      "UPDATE offline_queue SET result_ref = ?1 WHERE id = ?2 AND author_handle = ?3",
      params![result_ref, id, author_handle],
    )?;
    if affected == 0 {
      return Err(crate::sqlite::Error::ExecuteFailed(
        "Offline action not found or not owned by session".into(),
      ));
    }
    Ok(())
  }

  // ─── Nostr Outbox ─────────────────────────────────────

  /// Persist an already-signed event so delivery survives a crash or relay outage.
  ///
  /// Idempotent on both `event_id` and `local_post_id`: replaying a post after
  /// going offline reuses the single event that was signed at creation time
  /// instead of producing a second event for the same post.
  pub fn queue_nostr_event(
    &self,
    event_id: &str,
    local_post_id: i64,
    author_handle: &str,
    event_json: &str,
  ) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      r#"INSERT OR IGNORE INTO nostr_outbox
       (event_id, local_post_id, author_handle, event_json)
       VALUES (?1, ?2, ?3, ?4)"#,
      params![event_id, local_post_id, author_handle, event_json],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  /// Return the event already signed for a post, so the published id is stable.
  pub fn nostr_event_for_post(
    &self,
    local_post_id: i64,
  ) -> Result<Option<(String, String)>, String> {
    let conn = self.conn.lock().unwrap();
    let result = conn.query_row(
      "SELECT event_id, event_json FROM nostr_outbox WHERE local_post_id = ?1",
      params![local_post_id],
      |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
    );
    match result {
      Ok(row) => Ok(Some(row)),
      Err(crate::sqlite::Error::QueryReturnedNoRows) => Ok(None),
      Err(e) => Err(e.to_string()),
    }
  }

  /// Signed events that are due for another relay attempt, oldest first.
  pub fn due_nostr_outbox(
    &self,
    author_handle: &str,
    limit: i64,
  ) -> Result<Vec<NostrOutboxItem>, String> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn
      .prepare(
        r#"SELECT event_id, local_post_id, author_handle, event_json, attempt_count
           FROM nostr_outbox
          WHERE author_handle = ?1
            AND state = 'pending'
            AND next_attempt_at <= datetime('now')
          ORDER BY created_at ASC LIMIT ?2"#,
      )
      .map_err(|e| e.to_string())?;
    let rows = stmt
      .query_map(params![author_handle, limit.clamp(1, 50)], |row| {
        Ok(NostrOutboxItem {
          event_id: row.get(0)?,
          local_post_id: row.get(1)?,
          author_handle: row.get(2)?,
          event_json: row.get(3)?,
          attempt_count: row.get(4)?,
        })
      })
      .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
  }

  /// A relay accepted the event: bind the id to the post and clear the row.
  /// Both writes happen under the same connection lock so the post never keeps a
  /// published id that the outbox still believes is undelivered.
  pub fn ack_nostr_outbox(&self, event_id: &str, local_post_id: i64) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE posts SET nostr_event_id = ?1, relay_url = 'self-published' WHERE id = ?2",
      params![event_id, local_post_id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
      "DELETE FROM nostr_outbox WHERE event_id = ?1",
      params![event_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  /// Delivery failed for now: keep the exact event and retry after a backoff.
  pub fn mark_nostr_outbox_retry(&self, event_id: &str, error: &str) -> Result<(), String> {
    let conn = self.conn.lock().unwrap();
    let error: String = error.chars().take(500).collect();
    conn.execute(
      r#"UPDATE nostr_outbox
          SET state = 'pending', attempt_count = attempt_count + 1,
              next_attempt_at = datetime('now', '+60 seconds'),
              last_error = ?1, updated_at = datetime('now')
        WHERE event_id = ?2"#,
      params![error, event_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
  }

  /// Events still waiting for a relay, plus the oldest queued timestamp.
  pub fn nostr_outbox_summary(&self, author_handle: &str) -> Result<(i64, Option<String>), String> {
    let conn = self.conn.lock().unwrap();
    let (count, oldest): (i64, Option<String>) = conn
      .query_row(
        r#"SELECT COUNT(*), MIN(created_at) FROM nostr_outbox
           WHERE author_handle = ?1 AND state = 'pending'"#,
        params![author_handle],
        |r| Ok((r.get(0)?, r.get(1)?)),
      )
      .map_err(|e| e.to_string())?;
    Ok((count, oldest))
  }

  /// Events still waiting for a relay.
  pub fn count_nostr_outbox(&self, author_handle: &str) -> Result<i64, String> {
    self.nostr_outbox_summary(author_handle).map(|(count, _)| count)
  }

  // ─── Device Sync Log ──────────────────────────────────

  pub fn log_device_sync(&self, device_id: &str, sync_type: &str, items_count: i64, duration_ms: i64, success: bool) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO device_sync_log (device_id, sync_type, items_count, duration_ms, success) VALUES (?1, ?2, ?3, ?4, ?5)",
      params![device_id, sync_type, items_count, duration_ms, if success { 1 } else { 0 }],
    )?;
    Ok(())
  }

  pub fn get_device_sync_history(&self, device_id: &str) -> Result<Vec<(String, i64, i64, bool)>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT sync_type, items_count, duration_ms, success FROM device_sync_log WHERE device_id = ?1 ORDER BY created_at DESC LIMIT 50"
    )?;
    let rows = stmt.query_map(params![device_id], |row| {
      Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?, row.get::<_, i64>(2)?, row.get::<_, i64>(3)? != 0))
    })?;
    let mut history = Vec::new();
    for row in rows {
      history.push(row?);
    }
    Ok(history)
  }

  // ─── Cross-Device Data Retrieval ─────────────────────

  pub fn get_user_account_data(&self, handle: &str) -> Result<serde_json::Value> {
    let conn = self.conn.lock().unwrap();
    
    // Get user info
    let sql = format!("{USER_SELECT} WHERE handle = ?1");
    let user: User = conn.query_row(&sql, params![handle], map_user_row)?;
    
    // Get user's posts
    let mut posts_stmt = conn.prepare(
      "SELECT id, author_handle, content, town_tag, replies_count, reposts_count, likes_count, created_at FROM posts WHERE author_handle = ?1 ORDER BY created_at DESC"
    )?;
    let posts = posts_stmt.query_map(params![handle], |row| {
      Ok(serde_json::json!({
        "id": row.get::<_, i64>(0)?,
        "author_handle": row.get::<_, String>(1)?,
        "content": row.get::<_, String>(2)?,
        "town_tag": row.get::<_, String>(3)?,
        "replies_count": row.get::<_, i64>(4)?,
        "reposts_count": row.get::<_, i64>(5)?,
        "likes_count": row.get::<_, i64>(6)?,
        "created_at": row.get::<_, String>(7)?,
      }))
    })?;
    let mut posts_list = Vec::new();
    for post in posts {
      posts_list.push(post?);
    }
    
    // Get wallet transactions
    let mut tx_stmt = conn.prepare(
      "SELECT tx_type, amount, description, balance_after, created_at FROM wallet_tx WHERE user_handle = ?1 ORDER BY created_at DESC"
    )?;
    let txs = tx_stmt.query_map(params![handle], |row| {
      Ok(serde_json::json!({
        "tx_type": row.get::<_, String>(0)?,
        "amount": row.get::<_, i64>(1)?,
        "description": row.get::<_, String>(2)?,
        "balance_after": row.get::<_, i64>(3)?,
        "created_at": row.get::<_, String>(4)?,
      }))
    })?;
    let mut tx_list = Vec::new();
    for tx in txs {
      tx_list.push(tx?);
    }
    
    Ok(serde_json::json!({
      "user": user,
      "posts": posts_list,
      "wallet_tx": tx_list,
    }))
  }

  // ─── Relay Consensus (Cache Poisoning Prevention) ───────

  /// Record a sighting of an event from a specific relay with its content hash
  pub fn record_relay_consensus(&self, event_id: &str, relay_url: &str, content_hash: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let changed = conn.execute(
      "INSERT OR IGNORE INTO relay_consensus (event_id, relay_url, content_hash) VALUES (?1, ?2, ?3)",
      params![event_id, relay_url, content_hash],
    )?;
    Ok(changed > 0)
  }

  /// Get all relay sightings for a given event
  pub fn get_relay_consensus(&self, event_id: &str) -> Result<Vec<(String, String)>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT relay_url, content_hash FROM relay_consensus WHERE event_id = ?1"
    )?;
    let rows = stmt.query_map(params![event_id], |row| {
      Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut results = Vec::new();
    for row in rows {
      results.push(row?);
    }
    Ok(results)
  }

  /// Check if an event has consensus across at least min_relays with the same content hash
  pub fn validate_relay_consensus(&self, event_id: &str, min_relays: usize) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COUNT(DISTINCT relay_url) FROM relay_consensus WHERE event_id = ?1",
      params![event_id],
      |r| r.get(0),
    )?;
    if (count as usize) < min_relays {
      return Ok(false);
    }
    // Check if all relays agree on the same content hash
    let distinct_hashes: i64 = conn.query_row(
      "SELECT COUNT(DISTINCT content_hash) FROM relay_consensus WHERE event_id = ?1",
      params![event_id],
      |r| r.get(0),
    )?;
    Ok(distinct_hashes == 1)
  }

  /// Get consensus statistics for an event (relay count, unique hashes, agreement %)
  pub fn get_relay_consensus_stats(&self, event_id: &str) -> Result<(usize, usize, f64)> {
    let conn = self.conn.lock().unwrap();
    let total: i64 = conn.query_row(
      "SELECT COUNT(*) FROM relay_consensus WHERE event_id = ?1",
      params![event_id],
      |r| r.get(0),
    )?;
    let unique_hashes: i64 = conn.query_row(
      "SELECT COUNT(DISTINCT content_hash) FROM relay_consensus WHERE event_id = ?1",
      params![event_id],
      |r| r.get(0),
    )?;
    let max_count: i64 = conn.query_row(
      "SELECT MAX(c) FROM (SELECT COUNT(*) as c FROM relay_consensus WHERE event_id = ?1 GROUP BY content_hash)",
      params![event_id],
      |r| r.get(0),
    ).unwrap_or(0);
    let agreement = if total > 0 {
      (max_count as f64) / (total as f64)
    } else {
      0.0
    };
    Ok((total as usize, unique_hashes as usize, agreement))
  }

  // ─── MIDF Graph-Based Anomaly Detection ─────────────────

  /// Get the follower graph: all followers of a user and their followers
  pub fn get_follower_graph(&self, handle: &str, depth: usize) -> Result<Vec<(String, String)>> {
    if depth == 0 {
      return Ok(Vec::new());
    }
    let conn = self.conn.lock().unwrap();
    let mut edges = Vec::new();
    // Depth 1: direct followers
    let mut stmt = conn.prepare(
      "SELECT follower_handle FROM follows WHERE followed_handle = ?1"
    )?;
    let rows = stmt.query_map(params![handle], |row| {
      Ok(row.get::<_, String>(0)?)
    })?;
    let mut direct_followers = Vec::new();
    for row in rows {
      let follower = row?;
      edges.push((follower.clone(), handle.to_string()));
      direct_followers.push(follower);
    }
    // Depth 2: followers of followers
    if depth > 1 {
      for follower in direct_followers {
        let mut stmt2 = conn.prepare(
          "SELECT follower_handle FROM follows WHERE followed_handle = ?1"
        )?;
        let rows2 = stmt2.query_map(params![&follower], |row| {
          Ok(row.get::<_, String>(0)?)
        })?;
        for row in rows2 {
          let f2 = row?;
          edges.push((f2, follower.clone()));
        }
      }
    }
    Ok(edges)
  }

  /// Detect star pattern: one user followed by many accounts with very few followers themselves
  /// Returns a score 0.0-1.0 where 1.0 = strong star pattern (likely bot farm)
  pub fn get_star_pattern_score(&self, handle: &str) -> Result<f64> {
    let conn = self.conn.lock().unwrap();
    // Count followers of this user
    let follower_count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM follows WHERE followed_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    if follower_count == 0 {
      return Ok(0.0);
    }
    // Count how many of those followers have < 3 followers themselves (indicator of bot accounts)
    let mut stmt = conn.prepare(
      "SELECT f.follower_handle, COUNT(f2.follower_handle) as f2_count
       FROM follows f
       LEFT JOIN follows f2 ON f2.followed_handle = f.follower_handle
       WHERE f.followed_handle = ?1
       GROUP BY f.follower_handle"
    )?;
    let rows = stmt.query_map(params![handle], |row| {
      Ok(row.get::<_, i64>(1)?)
    })?;
    let mut low_follower_count = 0;
    let mut total = 0;
    for row in rows {
      let count = row?;
      total += 1;
      if count < 3 {
        low_follower_count += 1;
      }
    }
    if total == 0 {
      return Ok(0.0);
    }
    let ratio = (low_follower_count as f64) / (total as f64);
    // Normalize: if >80% of followers have <3 followers, score approaches 1.0
    let score = (ratio / 0.8).min(1.0);
    Ok(score)
  }

  /// Calculate degree centrality (how well-connected a user is in the network)
  /// Returns a score 0.0-1.0 based on follow connections relative to total users
  pub fn get_network_centrality(&self, handle: &str) -> Result<f64> {
    let conn = self.conn.lock().unwrap();
    let total_users: i64 = conn.query_row(
      "SELECT COUNT(*) FROM users", (),
      |r| r.get(0),
    )?;
    if total_users <= 1 {
      return Ok(0.0);
    }
    let connections: i64 = conn.query_row(
      "SELECT COUNT(*) FROM follows WHERE follower_handle = ?1 OR followed_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    let max_possible = (total_users - 1) * 2; // can follow and be followed by everyone else
    let score = (connections as f64) / (max_possible as f64);
    Ok(score.min(1.0))
  }

  /// Calculate follower velocity: followers gained in the last 7 days vs total followers
  /// Returns a score 0.0-1.0 where 1.0 = sudden spike (possible Sybil attack)
  pub fn get_follower_velocity(&self, handle: &str) -> Result<f64> {
    let conn = self.conn.lock().unwrap();
    let total_followers: i64 = conn.query_row(
      "SELECT COUNT(*) FROM follows WHERE followed_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    if total_followers == 0 {
      return Ok(0.0);
    }
    let recent_followers: i64 = conn.query_row(
      "SELECT COUNT(*) FROM follows WHERE followed_handle = ?1 AND created_at >= datetime('now', '-7 days')",
      params![handle],
      |r| r.get(0),
    )?;
    // Score: if >50% of followers arrived in last 7 days, suspicious
    let ratio = (recent_followers as f64) / (total_followers as f64);
    let score = (ratio / 0.5).min(1.0);
    Ok(score)
  }

  /// Detect self-interaction: likes/replies on own posts
  /// Returns a score 0.0-1.0 where 1.0 = mostly self-interacting
  pub fn get_self_interaction_score(&self, handle: &str) -> Result<f64> {
    let conn = self.conn.lock().unwrap();
    // Self-likes
    let self_likes: i64 = conn.query_row(
      "SELECT COUNT(*) FROM likes l JOIN posts p ON l.post_id = p.id WHERE p.author_handle = ?1 AND l.user_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    let total_likes: i64 = conn.query_row(
      "SELECT COUNT(*) FROM likes l JOIN posts p ON l.post_id = p.id WHERE p.author_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    // Self-replies
    let self_replies: i64 = conn.query_row(
      "SELECT COUNT(*) FROM replies r JOIN posts p ON r.post_id = p.id WHERE p.author_handle = ?1 AND r.author_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    let total_replies: i64 = conn.query_row(
      "SELECT COUNT(*) FROM replies r JOIN posts p ON r.post_id = p.id WHERE p.author_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    let like_ratio = if total_likes > 0 { (self_likes as f64) / (total_likes as f64) } else { 0.0 };
    let reply_ratio = if total_replies > 0 { (self_replies as f64) / (total_replies as f64) } else { 0.0 };
    let score = ((like_ratio + reply_ratio) / 2.0).min(1.0);
    Ok(score)
  }

  /// Detect content similarity: how many posts have very similar content (copy-paste spam)
  /// Simple heuristic: posts with identical first 50 characters
  /// Returns a score 0.0-1.0 where 1.0 = all content is identical
  pub fn get_content_similarity_score(&self, handle: &str) -> Result<f64> {
    let conn = self.conn.lock().unwrap();
    let total_posts: i64 = conn.query_row(
      "SELECT COUNT(*) FROM posts WHERE author_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    if total_posts <= 1 {
      return Ok(0.0);
    }
    // Count posts with duplicate first 50 chars
    let mut stmt = conn.prepare(
      "SELECT SUBSTR(content, 1, 50) as prefix, COUNT(*) as c
       FROM posts WHERE author_handle = ?1
       GROUP BY prefix HAVING c > 1"
    )?;
    let rows = stmt.query_map(params![handle], |row| {
      Ok(row.get::<_, i64>(1)?)
    })?;
    let mut duplicate_posts = 0;
    for row in rows {
      let count = row?;
      duplicate_posts += count;
    }
    let score = (duplicate_posts as f64) / (total_posts as f64);
    Ok(score.min(1.0))
  }

  /// Detect temporal pattern: many posts in a very short time window (bot behavior)
  /// Returns a score 0.0-1.0 where 1.0 = burst posting detected
  pub fn get_temporal_pattern_score(&self, handle: &str) -> Result<f64> {
    let conn = self.conn.lock().unwrap();
    let total_posts: i64 = conn.query_row(
      "SELECT COUNT(*) FROM posts WHERE author_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    if total_posts == 0 {
      return Ok(0.0);
    }
    // Count posts within same hour (max 4 posts/hour considered normal)
    let mut stmt = conn.prepare(
      "SELECT strftime('%Y-%m-%d %H', created_at) as hour, COUNT(*) as c
       FROM posts WHERE author_handle = ?1
       GROUP BY hour HAVING c > 4"
    )?;
    let rows = stmt.query_map(params![handle], |row| {
      Ok(row.get::<_, i64>(1)?)
    })?;
    let mut _burst_hours = 0;
    let mut total_burst_posts = 0;
    for row in rows {
      let count = row?;
      _burst_hours += 1;
      total_burst_posts += count - 4; // excess posts
    }
    let score = if total_posts > 0 {
      (total_burst_posts as f64) / (total_posts as f64)
    } else {
      0.0
    };
    Ok(score.min(1.0))
  }

  /// Calculate composite Malicious Intent Vector (MIDF) score
  /// Returns a struct with all dimensions and overall score
  pub fn calculate_malicious_intent_vector(&self, handle: &str) -> Result<serde_json::Value> {
    let star = self.get_star_pattern_score(handle)?;
    let centrality = self.get_network_centrality(handle)?;
    let velocity = self.get_follower_velocity(handle)?;
    let self_int = self.get_self_interaction_score(handle)?;
    let similarity = self.get_content_similarity_score(handle)?;
    let temporal = self.get_temporal_pattern_score(handle)?;

    // Weighted composite score (weights from MIDF-inspired heuristics)
    // High star pattern = strong Sybil indicator
    // High follower velocity = sudden growth attack
    // High self-interaction = reward farming
    // High content similarity = spam bot
    // High temporal pattern = automated posting
    // Low network centrality + high star pattern = isolated bot farm
    let overall = (
      star * 0.30 +           // Star pattern: highest weight for Sybil detection
      velocity * 0.25 +       // Follower velocity: rapid growth attack
      self_int * 0.20 +       // Self-interaction: reward farming
      similarity * 0.15 +     // Content similarity: spam
      temporal * 0.10         // Temporal pattern: automation
    ).min(1.0);

    // Store the scores
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO malicious_intent_scores (handle, overall_score, follower_velocity, network_centrality, content_similarity, temporal_pattern, self_interaction, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, datetime('now'))
       ON CONFLICT(handle) DO UPDATE SET
         overall_score = excluded.overall_score,
         follower_velocity = excluded.follower_velocity,
         network_centrality = excluded.network_centrality,
         content_similarity = excluded.content_similarity,
         temporal_pattern = excluded.temporal_pattern,
         self_interaction = excluded.self_interaction,
         updated_at = excluded.updated_at",
      params![handle, overall, velocity, centrality, similarity, temporal, self_int],
    )?;

    Ok(serde_json::json!({
      "handle": handle,
      "overallScore": overall,
      "dimensions": {
        "starPattern": star,
        "networkCentrality": centrality,
        "followerVelocity": velocity,
        "selfInteraction": self_int,
        "contentSimilarity": similarity,
        "temporalPattern": temporal,
      },
      "riskLevel": if overall > 0.7 { "high" } else if overall > 0.4 { "medium" } else { "low" },
      "updatedAt": chrono::Utc::now().to_rfc3339(),
    }))
  }

  /// Get the stored malicious intent scores for a user
  pub fn get_malicious_intent_scores(&self, handle: &str) -> Result<Option<serde_json::Value>> {
    let conn = self.conn.lock().unwrap();
    let result: Result<(f64, f64, f64, f64, f64, f64, String)> = conn.query_row(
      "SELECT overall_score, follower_velocity, network_centrality, content_similarity, temporal_pattern, self_interaction, updated_at
       FROM malicious_intent_scores WHERE handle = ?1",
      params![handle],
      |row| {
        Ok((
          row.get(0)?,
          row.get(1)?,
          row.get(2)?,
          row.get(3)?,
          row.get(4)?,
          row.get(5)?,
          row.get(6)?,
        ))
      },
    );
    match result {
      Ok((overall, velocity, centrality, similarity, temporal, self_int, updated)) => {
        Ok(Some(serde_json::json!({
          "handle": handle,
          "overallScore": overall,
          "dimensions": {
            "starPattern": 0.0, // Not stored separately; recalculate if needed
            "networkCentrality": centrality,
            "followerVelocity": velocity,
            "selfInteraction": self_int,
            "contentSimilarity": similarity,
            "temporalPattern": temporal,
          },
          "riskLevel": if overall > 0.7 { "high" } else if overall > 0.4 { "medium" } else { "low" },
          "updatedAt": updated,
        })))
      }
      Err(_) => Ok(None),
    }
  }

  /// Recalculate malicious intent scores for all users
  pub fn recalculate_all_malicious_intent_scores(&self) -> Result<usize> {
    // Collect handles first to avoid holding locks across calls
    let handles: Vec<String> = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare("SELECT handle FROM users")?;
      let rows = stmt.query_map((), |row| {
        Ok(row.get::<_, String>(0)?)
      })?;
      rows.collect::<Result<Vec<_>, _>>()?
    };
    let mut count = 0;
    for handle in handles {
      let _ = self.calculate_malicious_intent_vector(&handle)?;
      count += 1;
    }
    Ok(count)
  }

  // ─── Yard events (RSVP + tickets + guest list) ───────────

  fn map_yard_event_row(
    row: &crate::sqlite::Row,
  ) -> std::result::Result<YardEvent, crate::sqlite::Error> {
    let capacity: Option<i64> = row.get(11)?;
    let going: i64 = row.get(12)?;
    let waitlist: i64 = row.get(13)?;
    let rsvp_count: i64 = row.get(9)?;
    let spots = capacity.map(|c| (c - going).max(0));
    let user_rsvp: Option<String> = row.get(10)?;
    Ok(YardEvent {
      id: row.get(0)?,
      community_id: row.get(1)?,
      title: row.get(2)?,
      description: row.get(3)?,
      location: row.get(4)?,
      starts_at: row.get(5)?,
      ends_at: row.get(6)?,
      created_by: row.get(7)?,
      created_by_display_name: row.get(8)?,
      rsvp_count,
      going_count: going,
      waitlist_count: waitlist,
      user_rsvp: user_rsvp.filter(|s| !s.is_empty()),
      capacity,
      org_id: row.get(14)?,
      org_name: row.get(15)?,
      requires_org_member: row.get::<_, i64>(16).unwrap_or(0) == 1,
      ticket_price_wb: row.get::<_, i64>(17).unwrap_or(0),
      event_kind: row
        .get::<_, Option<String>>(18)?
        .unwrap_or_else(|| "general".into()),
      user_ticket_code: row.get(19)?,
      user_waitlisted: row.get::<_, i64>(20).unwrap_or(0) == 1,
      user_checked_in: row.get::<_, i64>(21).unwrap_or(0) == 1,
      spots_remaining: spots,
    })
  }

  pub fn list_yard_events(
    &self,
    community_id: &str,
    current_user: Option<&str>,
  ) -> Result<Vec<YardEvent>> {
    let count: i64 = {
      let conn = self.conn.lock().unwrap();
      conn.query_row(
        "SELECT COUNT(*) FROM yard_events WHERE community_id = ?1",
        params![community_id],
        |r| r.get(0),
      )?
    };
    if count == 0 {
      self.seed_yard_events_for_community(community_id)?;
    }
    let conn = self.conn.lock().unwrap();
    let _ = crate::events_ticketing::seed_service_events(&conn);
    let sql = "
      SELECT e.id, e.community_id, e.title, e.description, e.location, e.starts_at, e.ends_at,
             e.created_by, COALESCE(u.display_name, e.created_by) AS display_name,
             (SELECT COUNT(*) FROM yard_event_rsvps r WHERE r.event_id = e.id) AS rsvp_count,
             ur.status AS user_rsvp,
             e.capacity,
             (SELECT COUNT(*) FROM yard_event_rsvps r
              WHERE r.event_id = e.id AND r.status = 'going' AND COALESCE(r.waitlisted, 0) = 0) AS going_count,
             (SELECT COUNT(*) FROM yard_event_rsvps r
              WHERE r.event_id = e.id AND (r.status = 'waitlist' OR COALESCE(r.waitlisted, 0) = 1)) AS waitlist_count,
             e.org_id, o.name,
             COALESCE(e.requires_org_member, 0),
             COALESCE(e.ticket_price_wb, 0),
             COALESCE(e.event_kind, 'general'),
             ur.ticket_code,
             COALESCE(ur.waitlisted, 0),
             COALESCE(ur.checked_in, 0)
      FROM yard_events e
      LEFT JOIN users u ON u.handle = e.created_by
      LEFT JOIN connect_orgs o ON o.id = e.org_id
      LEFT JOIN yard_event_rsvps ur ON ur.event_id = e.id AND ur.handle = ?2
      WHERE e.community_id = ?1
      ORDER BY e.starts_at ASC
    ";
    let user_key = current_user.unwrap_or("");
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![community_id, user_key], Self::map_yard_event_row)?;
    let mut events = Vec::new();
    for row in rows {
      events.push(row?);
    }
    Ok(events)
  }

  pub fn create_yard_event(
    &self,
    community_id: &str,
    created_by: &str,
    title: &str,
    description: &str,
    location: &str,
    starts_at: &str,
    ends_at: Option<&str>,
    capacity: Option<i64>,
    org_id: Option<&str>,
    requires_org_member: bool,
    ticket_price_wb: i64,
    event_kind: Option<&str>,
  ) -> Result<YardEvent, AppError> {
    let title = title.trim();
    if title.is_empty() || title.len() > 200 {
      return Err(AppError::Validation(
        "Title must be 1-200 characters".into(),
      ));
    }
    if starts_at.trim().is_empty() {
      return Err(AppError::Validation("Start time required".into()));
    }
    if !self
      .is_yard_member(created_by, community_id)
      .map_err(AppError::from)?
    {
      return Err(AppError::Validation(
        "Join the yard before creating events".into(),
      ));
    }
    let price = ticket_price_wb.max(0);
    let kind = event_kind
      .map(|s| s.trim().to_lowercase())
      .filter(|s| !s.is_empty())
      .unwrap_or_else(|| "general".into());
    let cap = capacity.filter(|&c| c > 0);
    let conn = self.conn.lock().unwrap();
    if let Some(oid) = org_id {
      let exists: i64 = conn
        .query_row(
          "SELECT COUNT(*) FROM connect_orgs WHERE id = ?1",
          params![oid],
          |r| r.get(0),
        )
        .map_err(AppError::from)?;
      if exists == 0 {
        return Err(AppError::Validation("Club/org not found".into()));
      }
    }
    conn
      .execute(
        "INSERT INTO yard_events
          (community_id, title, description, location, starts_at, ends_at, created_by,
           capacity, org_id, requires_org_member, ticket_price_wb, event_kind)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
          community_id,
          title,
          description.trim(),
          location.trim(),
          starts_at.trim(),
          ends_at.map(str::trim),
          created_by,
          cap,
          org_id,
          requires_org_member as i64,
          price,
          kind
        ],
      )
      .map_err(AppError::from)?;
    let id = conn.last_insert_rowid();
    let display_name: String = conn
      .query_row(
        "SELECT display_name FROM users WHERE handle = ?1",
        params![created_by],
        |r| r.get(0),
      )
      .map_err(AppError::from)?;
    let o_name = org_id
      .and_then(|id| crate::events_ticketing::org_name(&conn, id).ok().flatten());
    Ok(YardEvent {
      id,
      community_id: community_id.to_string(),
      title: title.to_string(),
      description: description.trim().to_string(),
      location: location.trim().to_string(),
      starts_at: starts_at.trim().to_string(),
      ends_at: ends_at.map(|s| s.trim().to_string()),
      created_by: created_by.to_string(),
      created_by_display_name: display_name,
      rsvp_count: 0,
      going_count: 0,
      waitlist_count: 0,
      user_rsvp: None,
      capacity: cap,
      org_id: org_id.map(|s| s.to_string()),
      org_name: o_name,
      requires_org_member,
      ticket_price_wb: price,
      event_kind: kind,
      user_ticket_code: None,
      user_waitlisted: false,
      user_checked_in: false,
      spots_remaining: cap,
    })
  }

  pub fn rsvp_yard_event(
    &self,
    handle: &str,
    event_id: i64,
    status: &str,
  ) -> Result<RsvpYardEventResult, AppError> {
    let want_going = status != "interested";
    let mut final_status = if want_going { "going" } else { "interested" };

    let meta = {
      let conn = self.conn.lock().unwrap();
      conn
        .query_row(
          "SELECT community_id, title, created_by, capacity, org_id,
                  COALESCE(requires_org_member, 0), COALESCE(ticket_price_wb, 0)
           FROM yard_events WHERE id = ?1",
          params![event_id],
          |r| {
            Ok((
              r.get::<_, String>(0)?,
              r.get::<_, String>(1)?,
              r.get::<_, String>(2)?,
              r.get::<_, Option<i64>>(3)?,
              r.get::<_, Option<String>>(4)?,
              r.get::<_, i64>(5)?,
              r.get::<_, i64>(6)?,
            ))
          },
        )
        .optional()
        .map_err(AppError::from)?
    };
    let Some((community_id, title, host, capacity, org_id, requires_org, ticket_price)) = meta
    else {
      return Err(AppError::Validation("Event not found".into()));
    };

    if !self
      .is_yard_member(handle, &community_id)
      .map_err(AppError::from)?
    {
      return Err(AppError::Validation(
        "Join the yard before RSVPing".into(),
      ));
    }

    let conn = self.conn.lock().unwrap();

    if requires_org == 1 {
      let oid = org_id.as_deref().unwrap_or("");
      if oid.is_empty()
        || !crate::events_ticketing::is_org_member(&conn, oid, handle).map_err(AppError::from)?
      {
        return Err(AppError::Validation(
          "This event is club-exclusive — join the club on ProjectConnect first".into(),
        ));
      }
    }

    // Existing RSVP?
    let existing: Option<(String, i64, i64)> = conn
      .query_row(
        "SELECT status, COALESCE(paid_wb, 0), COALESCE(waitlisted, 0)
         FROM yard_event_rsvps WHERE event_id = ?1 AND handle = ?2",
        params![event_id, handle],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
      )
      .optional()
      .map_err(AppError::from)?;

    let mut waitlisted = false;
    if want_going {
      if let Some(cap) = capacity {
        let going = crate::events_ticketing::going_count(&conn, event_id).map_err(AppError::from)?;
        let already_going = existing
          .as_ref()
          .map(|(s, _, w)| s == "going" && *w == 0)
          .unwrap_or(false);
        if !already_going && going >= cap {
          final_status = "waitlist";
          waitlisted = true;
        }
      }
    }

    let ticket_code = crate::events_ticketing::make_ticket_code(event_id, handle);
    let mut paid_wb = existing.as_ref().map(|(_, p, _)| *p).unwrap_or(0);

    // Charge ticket only when moving into confirmed going and price > 0 and not yet paid
    if final_status == "going" && !waitlisted && ticket_price > 0 && paid_wb == 0 {
      paid_wb = crate::events_ticketing::charge_ticket(
        &conn,
        handle,
        &host,
        ticket_price,
        event_id,
        &title,
      )?;
    }

    let pass_json = crate::events_ticketing::build_pass_json(
      event_id,
      &title,
      &community_id,
      handle,
      final_status,
      &ticket_code,
      paid_wb,
      waitlisted,
    );

    let is_new = existing.is_none();
    if is_new {
      conn
        .execute(
          "INSERT INTO yard_event_rsvps
            (event_id, handle, status, ticket_code, paid_wb, waitlisted, pass_json)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
          params![
            event_id,
            handle,
            final_status,
            ticket_code,
            paid_wb,
            waitlisted as i64,
            pass_json
          ],
        )
        .map_err(AppError::from)?;
    } else {
      conn
        .execute(
          "UPDATE yard_event_rsvps
           SET status = ?1, ticket_code = COALESCE(ticket_code, ?2),
               paid_wb = ?3, waitlisted = ?4, pass_json = ?5
           WHERE event_id = ?6 AND handle = ?7",
          params![
            final_status,
            ticket_code,
            paid_wb,
            waitlisted as i64,
            pass_json,
            event_id,
            handle
          ],
        )
        .map_err(AppError::from)?;
    }
    drop(conn);

    let earn = if is_new {
      let quality = self.update_engagement_quality(handle).unwrap_or(1.0);
      let wb_nominal = self.throttle_rewards(handle, 2.0, quality);
      let throttled = self.rewards_throttled(handle);
      let wb_actual = self
        .grant_weix_bucks(handle, wb_nominal, "Event RSVP")
        .map_err(AppError::from)?;
      if !throttled {
        let _ = self.grant_karma(handle, &community_id, 0, 2, "Event RSVP");
      }
      EarnResult::build(wb_nominal, wb_actual, 0, 2, throttled)
    } else {
      EarnResult::default()
    };

    let pass: Option<serde_json::Value> = serde_json::from_str(&pass_json).ok();
    Ok(RsvpYardEventResult {
      rsvped: true,
      status: final_status.to_string(),
      earn,
      ticket_code: Some(ticket_code),
      waitlisted,
      paid_wb,
      pass,
    })
  }

  pub fn cancel_yard_event_rsvp(&self, handle: &str, event_id: i64) -> Result<bool, AppError> {
    let conn = self.conn.lock().unwrap();
    let row: Option<(i64, String, String)> = conn
      .query_row(
        "SELECT COALESCE(r.paid_wb, 0), e.created_by, e.title
         FROM yard_event_rsvps r
         JOIN yard_events e ON e.id = r.event_id
         WHERE r.event_id = ?1 AND r.handle = ?2",
        params![event_id, handle],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
      )
      .optional()
      .map_err(AppError::from)?;
    let Some((paid, host, _title)) = row else {
      return Ok(false);
    };
    if paid > 0 {
      crate::events_ticketing::refund_ticket(&conn, handle, &host, paid, event_id)?;
    }
    let removed = conn
      .execute(
        "DELETE FROM yard_event_rsvps WHERE event_id = ?1 AND handle = ?2",
        params![event_id, handle],
      )
      .map_err(AppError::from)?;
    Ok(removed > 0)
  }

  pub fn list_event_guests(
    &self,
    caller: &str,
    event_id: i64,
  ) -> Result<Vec<crate::events_ticketing::EventGuest>, AppError> {
    let conn = self.conn.lock().unwrap();
    let (community_id, created_by): (String, String) = conn
      .query_row(
        "SELECT community_id, created_by FROM yard_events WHERE id = ?1",
        params![event_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
      )
      .optional()
      .map_err(AppError::from)?
      .ok_or_else(|| AppError::Validation("Event not found".into()))?;
    drop(conn);

    let role = self
      .get_community_role(&community_id, caller)
      .map_err(AppError::from)?;
    let is_mod = role == "Admin" || role == "Yard Mod" || created_by == caller;
    if !is_mod {
      return Err(AppError::Validation(
        "Only event host or yard mods can view the guest list".into(),
      ));
    }
    let conn = self.conn.lock().unwrap();
    crate::events_ticketing::list_guests(&conn, event_id).map_err(AppError::from)
  }

  pub fn check_in_event_guest(
    &self,
    caller: &str,
    event_id: i64,
    ticket_or_handle: &str,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    let (community_id, created_by): (String, String) = conn
      .query_row(
        "SELECT community_id, created_by FROM yard_events WHERE id = ?1",
        params![event_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
      )
      .optional()
      .map_err(AppError::from)?
      .ok_or_else(|| AppError::Validation("Event not found".into()))?;
    drop(conn);
    let role = self
      .get_community_role(&community_id, caller)
      .map_err(AppError::from)?;
    if role != "Admin" && role != "Yard Mod" && created_by != caller {
      return Err(AppError::Validation(
        "Only host or yard mods can check in guests".into(),
      ));
    }
    let conn = self.conn.lock().unwrap();
    crate::events_ticketing::check_in(&conn, event_id, ticket_or_handle)
  }

  /// Students with Pro Profile openToWork or openToResearch (Billy outreach board).
  pub fn list_open_to_opportunities(
    &self,
    filter: Option<&str>,
  ) -> Result<Vec<serde_json::Value>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT handle, display_name, university, town, COALESCE(pro_profile_json, '{}'),
              COALESCE(post_karma, 0) + COALESCE(comment_karma, 0)
       FROM users
       WHERE pro_profile_json IS NOT NULL AND pro_profile_json != '' AND pro_profile_json != '{}'",
    )?;
    let rows = stmt.query_map((), |row| {
      Ok((
        row.get::<_, String>(0)?,
        row.get::<_, String>(1)?,
        row.get::<_, String>(2)?,
        row.get::<_, String>(3)?,
        row.get::<_, String>(4)?,
        row.get::<_, i64>(5)?,
      ))
    })?;
    let filter = filter.unwrap_or("all");
    let mut out = Vec::new();
    for row in rows {
      let (handle, display_name, university, town, json, karma) = row?;
      let v: serde_json::Value = serde_json::from_str(&json).unwrap_or(serde_json::json!({}));
      let open_work = v.get("openToWork").and_then(|x| x.as_bool()).unwrap_or(false);
      let open_research = v
        .get("openToResearch")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);
      if !open_work && !open_research {
        continue;
      }
      if filter == "work" && !open_work {
        continue;
      }
      if filter == "research" && !open_research {
        continue;
      }
      out.push(serde_json::json!({
        "handle": handle,
        "displayName": display_name,
        "university": university,
        "town": town,
        "headline": v.get("headline").and_then(|x| x.as_str()).unwrap_or(""),
        "major": v.get("major").and_then(|x| x.as_str()).unwrap_or(""),
        "skills": v.get("skills").cloned().unwrap_or(serde_json::json!([])),
        "portfolioUrl": v.get("portfolioUrl").and_then(|x| x.as_str()).unwrap_or(""),
        "experience": v.get("experience").and_then(|x| x.as_str()).unwrap_or(""),
        "openToWork": open_work,
        "openToResearch": open_research,
        "graduationYear": v.get("graduationYear").and_then(|x| x.as_str()).unwrap_or(""),
        "karma": karma,
      }));
    }
    // Sort by karma desc
    out.sort_by(|a, b| {
      b["karma"]
        .as_i64()
        .unwrap_or(0)
        .cmp(&a["karma"].as_i64().unwrap_or(0))
    });
    Ok(out)
  }

  // ─── Studio (portfolio + client delivery) ───

  pub fn studio_create_collection(
    &self,
    owner: &str,
    title: &str,
    description: &str,
    cover_ref: &str,
    visibility: &str,
  ) -> Result<crate::studio::StudioCollection, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::create_collection(&conn, owner, title, description, cover_ref, visibility)
      .map_err(AppError::from)
  }

  pub fn studio_list_collections(
    &self,
    owner: &str,
    viewer: Option<&str>,
  ) -> Result<Vec<crate::studio::StudioCollection>> {
    let public_only = viewer.map(|v| v != owner).unwrap_or(true);
    let conn = self.conn.lock().unwrap();
    crate::studio::list_collections(&conn, owner, public_only)
  }

  pub fn studio_add_collection_item(
    &self,
    owner: &str,
    collection_id: i64,
    media_ref: &str,
    caption: &str,
    kind: &str,
  ) -> Result<crate::studio::StudioCollectionItem, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::add_collection_item(&conn, collection_id, owner, media_ref, caption, kind)
      .map_err(AppError::from)
  }

  pub fn studio_list_collection_items(
    &self,
    collection_id: i64,
  ) -> Result<Vec<crate::studio::StudioCollectionItem>> {
    let conn = self.conn.lock().unwrap();
    crate::studio::list_collection_items(&conn, collection_id)
  }

  pub fn studio_create_shoot(
    &self,
    owner: &str,
    title: &str,
    description: &str,
    client_handle: &str,
    client_label: &str,
    access_mode: &str,
    price_wb: i64,
    pin_code: &str,
  ) -> Result<crate::studio::StudioShoot, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::create_shoot(
      &conn,
      owner,
      title,
      description,
      client_handle,
      client_label,
      access_mode,
      price_wb,
      pin_code,
    )
    .map_err(AppError::from)
  }

  pub fn studio_list_my_shoots(
    &self,
    handle: &str,
  ) -> Result<Vec<crate::studio::StudioShoot>> {
    let conn = self.conn.lock().unwrap();
    crate::studio::list_shoots_for_owner(&conn, handle)
  }

  pub fn studio_list_client_deliveries(
    &self,
    handle: &str,
  ) -> Result<Vec<crate::studio::StudioShoot>> {
    let conn = self.conn.lock().unwrap();
    crate::studio::list_shoots_for_client(&conn, handle)
  }

  pub fn studio_get_shoot(
    &self,
    shoot_id: i64,
    viewer: &str,
  ) -> Result<Option<crate::studio::StudioShoot>> {
    let conn = self.conn.lock().unwrap();
    crate::studio::get_shoot(&conn, shoot_id, viewer)
  }

  pub fn studio_add_asset(
    &self,
    owner: &str,
    shoot_id: i64,
    media_ref: &str,
    filename: &str,
    caption: &str,
    kind: &str,
  ) -> Result<crate::studio::StudioAsset, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::add_shoot_asset(&conn, shoot_id, owner, media_ref, filename, caption, kind)
      .map_err(AppError::from)
  }

  pub fn studio_list_assets(
    &self,
    shoot_id: i64,
    viewer: &str,
  ) -> Result<Vec<crate::studio::StudioAsset>, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::list_shoot_assets(&conn, shoot_id, viewer)
  }

  pub fn studio_publish_shoot(
    &self,
    owner: &str,
    shoot_id: i64,
  ) -> Result<crate::studio::StudioShoot, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::publish_shoot(&conn, shoot_id, owner)
  }

  pub fn studio_grant_access(
    &self,
    owner: &str,
    shoot_id: i64,
    client_handle: &str,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::grant_access(&conn, shoot_id, owner, client_handle)
  }

  pub fn studio_purchase_access(
    &self,
    buyer: &str,
    shoot_id: i64,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::purchase_access(&conn, shoot_id, buyer)
  }

  pub fn studio_export_manifest(
    &self,
    viewer: &str,
    shoot_id: i64,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::studio::export_manifest(&conn, shoot_id, viewer)
  }

  // ─── Club activities (templates, reading, tournaments, broadcast) ───

  pub fn list_club_templates(&self) -> Vec<crate::club_activities::ClubTemplate> {
    crate::club_activities::templates()
  }

  pub fn apply_club_template(
    &self,
    community_id: &str,
    template_id: &str,
    applied_by: &str,
  ) -> Result<serde_json::Value, AppError> {
    if !self
      .is_yard_member(applied_by, community_id)
      .map_err(AppError::from)?
    {
      return Err(AppError::Validation("Join the yard first".into()));
    }
    let conn = self.conn.lock().unwrap();
    crate::club_activities::apply_template(&conn, community_id, template_id, applied_by)
      .map_err(AppError::from)
  }

  pub fn list_applied_club_templates(&self, community_id: &str) -> Result<Vec<String>> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::list_applied_templates(&conn, community_id)
  }

  pub fn list_reading_circles(
    &self,
    community_id: &str,
  ) -> Result<Vec<crate::club_activities::ReadingCircle>> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::list_circles(&conn, community_id)
  }

  pub fn create_reading_circle(
    &self,
    community_id: &str,
    created_by: &str,
    title: &str,
    media_type: &str,
    description: &str,
    current_work: &str,
    org_id: Option<&str>,
  ) -> Result<crate::club_activities::ReadingCircle, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::create_circle(
      &conn,
      community_id,
      created_by,
      title,
      media_type,
      description,
      current_work,
      org_id,
    )
    .map_err(AppError::from)
  }

  pub fn join_reading_circle(&self, circle_id: i64, handle: &str) -> Result<(), AppError> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::join_circle(&conn, circle_id, handle).map_err(AppError::from)
  }

  pub fn set_reading_current(
    &self,
    circle_id: i64,
    work: &str,
    chapter: &str,
  ) -> Result<(), AppError> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::set_current_read(&conn, circle_id, work, chapter)
      .map_err(AppError::from)
  }

  pub fn get_reading_circle_creator(&self, circle_id: i64) -> Result<String, AppError> {
    let conn = self.conn.lock().unwrap();
    conn
      .query_row(
        "SELECT created_by FROM reading_circles WHERE id = ?1",
        params![circle_id],
        |r| r.get(0),
      )
      .map_err(|e| match e {
        crate::sqlite::Error::QueryReturnedNoRows => {
          AppError::Validation("Reading circle not found".into())
        }
        other => AppError::from(other),
      })
  }

  pub fn add_reading_entry(
    &self,
    circle_id: i64,
    handle: &str,
    entry_type: &str,
    title: &str,
    body: &str,
    media_ref: &str,
    chapter_label: &str,
  ) -> Result<crate::club_activities::ReadingEntry, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::add_entry(
      &conn,
      circle_id,
      handle,
      entry_type,
      title,
      body,
      media_ref,
      chapter_label,
    )
    .map_err(AppError::from)
  }

  pub fn list_reading_entries(
    &self,
    circle_id: i64,
  ) -> Result<Vec<crate::club_activities::ReadingEntry>> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::list_entries(&conn, circle_id)
  }

  pub fn list_tournaments(
    &self,
    community_id: &str,
  ) -> Result<Vec<crate::club_activities::Tournament>> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::list_tournaments(&conn, community_id)
  }

  pub fn create_tournament(
    &self,
    community_id: &str,
    created_by: &str,
    title: &str,
    game_title: &str,
    description: &str,
    max_players: i64,
    prize_text: &str,
    prize_wb: i64,
    event_id: Option<i64>,
  ) -> Result<crate::club_activities::Tournament, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::create_tournament(
      &conn,
      community_id,
      created_by,
      title,
      game_title,
      description,
      max_players,
      prize_text,
      prize_wb,
      event_id,
    )
    .map_err(AppError::from)
  }

  pub fn register_tournament(
    &self,
    tournament_id: i64,
    handle: &str,
  ) -> Result<serde_json::Value, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::register_entrant(&conn, tournament_id, handle).map_err(AppError::from)
  }

  pub fn list_tournament_entrants(
    &self,
    tournament_id: i64,
  ) -> Result<Vec<serde_json::Value>> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::list_entrants(&conn, tournament_id)
  }

  pub fn generate_tournament_bracket(
    &self,
    tournament_id: i64,
    host: &str,
  ) -> Result<Vec<crate::club_activities::TournamentMatch>, AppError> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::generate_bracket(&conn, tournament_id, host).map_err(AppError::from)
  }

  pub fn list_tournament_matches(
    &self,
    tournament_id: i64,
  ) -> Result<Vec<crate::club_activities::TournamentMatch>> {
    let conn = self.conn.lock().unwrap();
    crate::club_activities::list_matches(&conn, tournament_id)
  }

  pub fn report_tournament_match(
    &self,
    match_id: i64,
    reporter: &str,
    score_a: i64,
    score_b: i64,
  ) -> Result<crate::club_activities::TournamentMatch, AppError> {
    let conn = self.conn.lock().unwrap();
    let m = crate::club_activities::report_match_result(
      &conn, match_id, reporter, score_a, score_b,
    )
    .map_err(AppError::from)?;
    drop(conn);
    // Soft prize: if tournament completed and prize_wb > 0, grant to last match winner
    if m.status == "complete" {
      if let Ok(Some((status, prize_wb, _title))) = self.tournament_prize_meta(m.tournament_id) {
        if status == "completed" && prize_wb > 0 {
          if let Some(ref w) = m.winner {
            let _ = self.grant_weix_bucks(w, prize_wb, "Tournament prize");
          }
        }
      }
    }
    Ok(m)
  }

  fn tournament_prize_meta(&self, tournament_id: i64) -> Result<Option<(String, i64, String)>> {
    let conn = self.conn.lock().unwrap();
    conn
      .query_row(
        "SELECT status, prize_wb, title FROM tournaments WHERE id = ?1",
        params![tournament_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
      )
      .optional()
      .map_err(Into::into)
  }

  /// Faculty: post opportunity as a yard announcement post.
  pub fn broadcast_opportunity_to_yard(
    &self,
    opportunity_id: i64,
    broadcaster: &str,
  ) -> Result<CreatePostResult, AppError> {
    let conn = self.conn.lock().unwrap();
    let row: Option<(String, String, String, String)> = conn
      .query_row(
        "SELECT p.title, p.description, o.name, o.yard_id
         FROM connect_opportunities p
         JOIN connect_orgs o ON o.id = p.org_id
         WHERE p.id = ?1",
        params![opportunity_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
      )
      .optional()
      .map_err(AppError::from)?;
    let Some((title, desc, org_name, yard_id)) = row else {
      return Err(AppError::Validation("Opportunity not found".into()));
    };
    // Must be org member to broadcast
    let is_member: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM connect_org_members m
         JOIN connect_opportunities p ON p.org_id = m.org_id
         WHERE p.id = ?1 AND m.handle = ?2",
        params![opportunity_id, broadcaster],
        |r| r.get(0),
      )
      .map_err(AppError::from)?;
    if is_member == 0 {
      return Err(AppError::Validation(
        "Join the org to broadcast this opportunity".into(),
      ));
    }
    drop(conn);
    let town = if yard_id.trim().is_empty() {
      "tsu".to_string()
    } else {
      yard_id
    };
    let content = format!(
      "📢 Opportunity from {org_name}\n\n{title}\n\n{desc}\n\n→ Apply on ProjectConnect · /connect/opportunities/{opportunity_id}"
    );
    self
      .create_post(broadcaster, &content, &town, "announcements", &[])
      .map_err(AppError::from)
  }

  fn seed_yard_events_for_community(&self, community_id: &str) -> Result<()> {
    let now = chrono::Utc::now();
    let samples: Vec<(&str, &str, &str, i64, &str)> = match community_id {
      "tsu" => vec![
        (
          "Career Fair Prep & Networking",
          "Resume reviews, employer booths, and yard connections before the TSU career fair.",
          "Kean Hall Lobby",
          2,
          "demo_user",
        ),
        (
          "Homecoming Watch Party",
          "Tailgate vibes indoors — music, food trucks nearby, and live game stream.",
          "Student Center Ballroom",
          7,
          "jane_doe",
        ),
      ],
      "howard" => vec![
        (
          "Yard Networking Night",
          "Meet founders, alumni, and creators. Bring your elevator pitch.",
          "Founders Library Plaza",
          4,
          "jane_doe",
        ),
        (
          "Study Hall Power Session",
          "Quiet hours with accountability partners. Coffee provided.",
          "Undergraduate Library",
          1,
          "hbcustudent",
        ),
      ],
      "famu" => vec![
        (
          "Rattler Tailgate Mixer",
          "Pre-game meetup for FAMU students and alumni.",
          "Bragg Stadium Lot",
          5,
          "campus_king",
        ),
      ],
      "spelman" => vec![
        (
          "Spelman Sister Circle",
          "Open mic, mentorship intros, and community building.",
          "Manley Hall",
          3,
          "hbcustudent",
        ),
      ],
      "morehouse" => vec![
        (
          "Morehouse Alumni Panel",
          "Career paths in tech, finance, and entrepreneurship.",
          "Sale Hall",
          6,
          "alumnus_01",
        ),
      ],
      _ => vec![(
        "Yard Meetup",
        "Casual hangout for yard members — all welcome.",
        "Main Quad",
        3,
        "demo_user",
      )],
    };
    let conn = self.conn.lock().unwrap();
    for (title, desc, location, days_ahead, creator) in samples {
      let starts = (now + chrono::Duration::days(days_ahead))
        .format("%Y-%m-%dT%H:00:00Z")
        .to_string();
      let _ = conn.execute(
        "INSERT INTO yard_events (community_id, title, description, location, starts_at, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![community_id, title, desc, location, starts, creator],
      );
    }
    Ok(())
  }

  // ─── Yard membership, wall, profile extensions, karma ───

  pub fn join_yard(&self, handle: &str, community_id: &str) -> Result<JoinYardResult> {
    let community_id = community_id.trim().to_lowercase();
    validate_town(&community_id).map_err(|e| {
      crate::sqlite::Error::InvalidParameterName(e.to_string())
    })?;
    if !self.hbcu_exists(&community_id)? {
      return Err(crate::sqlite::Error::InvalidParameterName(format!(
        "Unknown HBCU yard id: {community_id}"
      )));
    }
    let conn = self.conn.lock().unwrap();
    let inserted = conn.execute(
      "INSERT OR IGNORE INTO yard_memberships (community_id, handle) VALUES (?1, ?2)",
      params![&community_id, handle],
    )?;
    // Keep home town aligned when joining
    let _ = conn.execute(
      "UPDATE users SET town = ?1 WHERE handle = ?2 AND (town IS NULL OR town = '' OR town = 'tsu')",
      params![&community_id, handle],
    );
    drop(conn);
    if inserted > 0 {
      if !self.community_has_owner(&community_id)? {
        self.set_community_role(&community_id, handle, "Admin")?;
      }
      let quality = self.update_engagement_quality(handle).unwrap_or(1.0);
      let wb_nominal = self.throttle_rewards(handle, 5.0, quality);
      let throttled = self.rewards_throttled(handle);
      let wb_actual = self.grant_weix_bucks(handle, wb_nominal, "Joined yard")?;
      if !throttled {
        self.grant_karma(handle, &community_id, 0, 3, "Joined yard")?;
      }
      Ok(JoinYardResult {
        joined: true,
        earn: EarnResult::build(wb_nominal, wb_actual, 0, 3, throttled),
      })
    } else {
      Ok(JoinYardResult {
        joined: false,
        earn: EarnResult::default(),
      })
    }
  }

  pub fn leave_yard(&self, handle: &str, community_id: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "DELETE FROM yard_memberships WHERE community_id = ?1 AND handle = ?2",
      params![community_id, handle],
    )?;
    Ok(())
  }

  pub fn is_yard_member(&self, handle: &str, community_id: &str) -> Result<bool> {
    let conn = self.conn.lock().unwrap();
    let count: i64 = conn.query_row(
      "SELECT COUNT(*) FROM yard_memberships WHERE community_id = ?1 AND handle = ?2",
      params![community_id, handle],
      |r| r.get(0),
    )?;
    Ok(count > 0)
  }

  pub fn list_yard_members(&self, community_id: &str) -> Result<Vec<String>> {
    let conn = self.conn.lock().unwrap();
    let mut stmt = conn.prepare(
      "SELECT handle FROM yard_memberships WHERE community_id = ?1 ORDER BY joined_at DESC",
    )?;
    let rows = stmt.query_map(params![community_id], |r| r.get(0))?;
    let mut handles = Vec::new();
    for row in rows {
      handles.push(row?);
    }
    Ok(handles)
  }

  pub fn create_wall_post(
    &self,
    wall_owner: &str,
    author: &str,
    content: &str,
    auto_approve_own: bool,
  ) -> Result<WallPostResult> {
    if content.is_empty() || content.len() > 5000 {
      return Err(crate::sqlite::Error::InvalidParameterName(
        "Content must be 1-5000 characters".into(),
      ));
    }
    let approved = auto_approve_own && wall_owner == author;
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "INSERT INTO wall_posts (wall_owner_handle, author_handle, content, approved) VALUES (?1, ?2, ?3, ?4)",
      params![wall_owner, author, content, if approved { 1 } else { 0 }],
    )?;
    let id = conn.last_insert_rowid();
    let display: String = conn.query_row(
      "SELECT display_name FROM users WHERE handle = ?1",
      params![author],
      |r| r.get(0),
    )?;
    drop(conn);
    let mut earn = EarnResult::default();
    if approved {
      let quality = self.update_engagement_quality(author).unwrap_or(1.0);
      let wb_nominal = self.throttle_rewards(author, 1.0, quality);
      let throttled = self.rewards_throttled(author);
      let wb_actual = self.grant_weix_bucks(author, wb_nominal, "Wall post")?;
      if !throttled {
        self.grant_karma(author, wall_owner, 0, 1, "Wall comment")?;
      }
      earn = EarnResult::build(wb_nominal, wb_actual, 0, 1, throttled);
    }
    Ok(WallPostResult {
      wall_post: WallPost {
        id,
        wall_owner_handle: wall_owner.to_string(),
        author_handle: author.to_string(),
        author_display_name: display,
        content: content.to_string(),
        approved,
        created_at: chrono::Utc::now().to_rfc3339(),
      },
      earn,
    })
  }

  pub fn list_wall_posts(&self, wall_owner: &str, viewer: &str) -> Result<Vec<WallPost>> {
    let conn = self.conn.lock().unwrap();
    let is_owner = wall_owner == viewer;
    let sql = if is_owner {
      "SELECT w.id, w.wall_owner_handle, w.author_handle, u.display_name, w.content, w.approved, w.created_at
       FROM wall_posts w JOIN users u ON u.handle = w.author_handle
       WHERE w.wall_owner_handle = ?1 ORDER BY w.created_at DESC LIMIT 50"
    } else {
      "SELECT w.id, w.wall_owner_handle, w.author_handle, u.display_name, w.content, w.approved, w.created_at
       FROM wall_posts w JOIN users u ON u.handle = w.author_handle
       WHERE w.wall_owner_handle = ?1 AND w.approved = 1 ORDER BY w.created_at DESC LIMIT 50"
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![wall_owner], |row| {
      Ok(WallPost {
        id: row.get(0)?,
        wall_owner_handle: row.get(1)?,
        author_handle: row.get(2)?,
        author_display_name: row.get(3)?,
        content: row.get(4)?,
        approved: row.get::<_, i64>(5)? != 0,
        created_at: row.get(6)?,
      })
    })?;
    let mut posts = Vec::new();
    for row in rows {
      posts.push(row?);
    }
    Ok(posts)
  }

  pub fn approve_wall_post(&self, wall_owner: &str, post_id: i64) -> Result<ApproveWallPostResult> {
    let conn = self.conn.lock().unwrap();
    let updated = conn.execute(
      "UPDATE wall_posts SET approved = 1 WHERE id = ?1 AND wall_owner_handle = ?2 AND approved = 0",
      params![post_id, wall_owner],
    )?;
    if updated == 0 {
      return Ok(ApproveWallPostResult {
        approved: false,
        earn: EarnResult::default(),
      });
    }
    let (author, _): (String, String) = conn.query_row(
      "SELECT author_handle, wall_owner_handle FROM wall_posts WHERE id = ?1",
      params![post_id],
      |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    drop(conn);
    let quality = self.update_engagement_quality(&author).unwrap_or(1.0);
    let wb_nominal = self.throttle_rewards(&author, 1.0, quality);
    let throttled = self.rewards_throttled(&author);
    let wb_actual = self.grant_weix_bucks(&author, wb_nominal, "Wall post approved")?;
    if !throttled {
      self.grant_karma(&author, wall_owner, 0, 1, "Wall post approved")?;
    }
    Ok(ApproveWallPostResult {
      approved: true,
      earn: EarnResult::build(wb_nominal, wb_actual, 0, 1, throttled),
    })
  }

  /// Nostr kind 6 repost — local mirror + reposts_count bump.
  pub fn create_repost(&self, user_handle: &str, post_id: i64) -> Result<RepostResult> {
    let conn = self.conn.lock().unwrap();
    let exists: bool = conn
      .query_row(
        "SELECT COUNT(*) FROM posts WHERE id = ?1",
        params![post_id],
        |r| r.get::<_, i64>(0),
      )
      .map(|c| c > 0)
      .unwrap_or(false);
    if !exists {
      return Err(crate::sqlite::Error::QueryReturnedNoRows);
    }
    let inserted = conn.execute(
      "INSERT OR IGNORE INTO reposts (user_handle, post_id) VALUES (?1, ?2)",
      params![user_handle, post_id],
    )?;
    if inserted == 0 {
      let count: i64 = conn.query_row(
        "SELECT reposts_count FROM posts WHERE id = ?1",
        params![post_id],
        |r| r.get(0),
      )?;
      return Ok(RepostResult {
        reposted: false,
        reposts_count: count,
      });
    }
    conn.execute(
      "UPDATE posts SET reposts_count = reposts_count + 1 WHERE id = ?1",
      params![post_id],
    )?;
    let count: i64 = conn.query_row(
      "SELECT reposts_count FROM posts WHERE id = ?1",
      params![post_id],
      |r| r.get(0),
    )?;
    Ok(RepostResult {
      reposted: true,
      reposts_count: count,
    })
  }

  pub fn list_reposts_for_handles(
    &self,
    handles: &[String],
    limit: i64,
    current_user: Option<&str>,
  ) -> Result<Vec<RepostFeedItem>> {
    if handles.is_empty() {
      return Ok(Vec::new());
    }
    let placeholders: String = handles.iter().map(|_| "?").collect::<Vec<_>>().join(",");
    let sql = format!(
      "SELECT r.user_handle, u.display_name, r.created_at, r.post_id
       FROM reposts r
       JOIN users u ON u.handle = r.user_handle
       WHERE r.user_handle IN ({placeholders})
       ORDER BY r.created_at DESC
       LIMIT ?"
    );
    let rows: Vec<(String, String, String, i64)> = {
      let conn = self.conn.lock().unwrap();
      let mut stmt = conn.prepare(&sql)?;
      let mut params: Vec<Box<dyn ToSql>> = handles
        .iter()
        .map(|h| Box::new(h.clone()) as Box<dyn ToSql>)
        .collect();
      params.push(Box::new(limit));
      let param_refs: Vec<&dyn ToSql> =
        params.iter().map(|p| p.as_ref()).collect();
      let mapped = stmt.query_map(crate::sqlite::Params::from_refs(&param_refs), |row| {
        Ok((
          row.get::<_, String>(0)?,
          row.get::<_, String>(1)?,
          row.get::<_, String>(2)?,
          row.get::<_, i64>(3)?,
        ))
      })?;
      let mut out = Vec::new();
      for row in mapped {
        out.push(row?);
      }
      out
    };
    let mut items = Vec::new();
    for (reposter_handle, reposter_display_name, reposted_at, post_id) in rows {
      if let Some(post) = self.get_post(post_id, current_user)? {
        items.push(RepostFeedItem {
          reposter_handle,
          reposter_display_name,
          reposted_at,
          post,
        });
      }
    }
    Ok(items)
  }

  pub fn update_pro_profile(&self, handle: &str, json: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET pro_profile_json = ?1 WHERE handle = ?2",
      params![json, handle],
    )?;
    Ok(())
  }

  pub fn update_profile_layout(&self, handle: &str, json: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET profile_layout_json = ?1 WHERE handle = ?2",
      params![json, handle],
    )?;
    Ok(())
  }

  pub fn update_top_friends(&self, handle: &str, json: &str) -> Result<()> {
    let conn = self.conn.lock().unwrap();
    conn.execute(
      "UPDATE users SET top_friends_json = ?1 WHERE handle = ?2",
      params![json, handle],
    )?;
    Ok(())
  }

  pub fn get_karma_leaderboard(&self, yard: Option<&str>, limit: i64) -> Result<Vec<KarmaLeaderboardEntry>> {
    let conn = self.conn.lock().unwrap();
    let (sql, yard_param): (String, Option<String>) = if let Some(y) = yard {
      (
        "SELECT handle, display_name, post_karma, comment_karma, town FROM users
         WHERE town = ?1
         ORDER BY (post_karma + comment_karma) DESC LIMIT ?2".to_string(),
        Some(y.to_string()),
      )
    } else {
      (
        "SELECT handle, display_name, post_karma, comment_karma, town FROM users
         ORDER BY (post_karma + comment_karma) DESC LIMIT ?1".to_string(),
        None,
      )
    };
    let mut stmt = conn.prepare(&sql)?;
    let mut entries = Vec::new();
    if let Some(y) = yard_param {
      let rows = stmt.query_map(params![y, limit], |row| {
        Ok(KarmaLeaderboardEntry {
          handle: row.get(0)?,
          display_name: row.get(1)?,
          post_karma: row.get(2)?,
          comment_karma: row.get(3)?,
          town: row.get(4)?,
        })
      })?;
      for row in rows {
        entries.push(row?);
      }
    } else {
      let rows = stmt.query_map(params![limit], |row| {
        Ok(KarmaLeaderboardEntry {
          handle: row.get(0)?,
          display_name: row.get(1)?,
          post_karma: row.get(2)?,
          comment_karma: row.get(3)?,
          town: row.get(4)?,
        })
      })?;
      for row in rows {
        entries.push(row?);
      }
    }
    Ok(entries)
  }

  pub fn get_earn_summary(&self, handle: &str) -> Result<EarnSummary> {
    let conn = self.conn.lock().unwrap();
    let (post_k, comment_k, wb, xp): (i64, i64, i64, i64) = conn.query_row(
      "SELECT COALESCE(post_karma,0), COALESCE(comment_karma,0), weix_bucks,
              COALESCE(contribution_xp, 0)
       FROM users WHERE handle = ?1",
      params![handle],
      |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let yards: i64 = conn.query_row(
      "SELECT COUNT(*) FROM yard_memberships WHERE handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    let uploads: i64 = conn.query_row(
      "SELECT COUNT(*) FROM blobs WHERE uploader_handle = ?1",
      params![handle],
      |r| r.get(0),
    )?;
    let earned_today: i64 = conn
      .query_row(
        "SELECT COALESCE(SUM(amount), 0) FROM wallet_tx
         WHERE user_handle = ?1 AND tx_type = 'earn'
           AND created_at >= datetime('now', '-1 day')",
        params![handle],
        |r| r.get(0),
      )
      .unwrap_or(0);
    let (tier, tier_label, daily_cap) = Self::tier_from_xp(xp);
    Ok(EarnSummary {
      total_wb: wb,
      post_karma: post_k,
      comment_karma: comment_k,
      yards_joined: yards,
      uploads_count: uploads,
      contribution_xp: xp,
      tier,
      tier_label: tier_label.to_string(),
      daily_cap_wb: daily_cap,
      earned_today_wb: earned_today,
    })
  }
}
