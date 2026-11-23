<script>
  import { errorMessage } from '../api/client.js';
  import * as oauthApi from '../api/oauth.js';

  let { user, refreshUser } = $props();

  const VERIFIED_STATUSES = ['verified', 'verified_eligible', 'verified_but_over_18'];

  let hackclubMessage = $state('');
  let hackclubError = $state('');
  let hackclubLoading = $state(false);

  let isHackclubLinked = $derived(!!user.hackclub_id);
  let verificationStatus = $derived(user.hackclub_verification_status);

  async function linkHackClub() {
    hackclubError = '';
    hackclubMessage = '';
    hackclubLoading = true;

    try {
      const data = await oauthApi.linkHackClub();

      if (data.url) {
        window.location.href = data.url;
      } else {
        hackclubError = data.message || "Couldn't start connecting Hack Club.";
        hackclubLoading = false;
      }
    } catch (err) {
      hackclubError = errorMessage(
        err,
        "Couldn't start connecting Hack Club.",
        "Couldn't start connecting Hack Club. Please try again.",
      );
      console.error(err);
      hackclubLoading = false;
    }
  }

  async function refreshVerification() {
    hackclubMessage = '';
    hackclubError = '';
    hackclubLoading = true;

    try {
      await oauthApi.refreshVerification();
      hackclubMessage = 'Verification status refreshed';
      await refreshUser();
    } catch (err) {
      hackclubError = errorMessage(err, 'Failed to refresh verification', 'An error occurred. Please try again.');
      console.error(err);
    } finally {
      hackclubLoading = false;
    }
  }

  function getVerificationStatusText(status) {
    const statusMap = {
      verified: 'Verified',
      verified_eligible: 'Verified (eligible for YSWS)',
      verified_but_over_18: 'Verified (over 18)',
      pending: 'Pending review',
      needs_submission: 'Needs submission',
      rejected: 'Rejected',
      not_found: 'Not found',
    };
    return statusMap[status] || status || 'Unknown';
  }

  function getVerificationStatusClass(status) {
    if (VERIFIED_STATUSES.includes(status)) {
      return 'status-verified';
    }
    if (status === 'pending') return 'status-pending';
    return 'status-unverified';
  }
</script>

<div class="row">
  <div class="row-main">
    <img src="https://assets.hackclub.com/icon-rounded.svg" alt="" class="row-icon" />
    <div class="row-text">
      <div class="row-title">
        Hack Club
        {#if isHackclubLinked}
          <span class="badge {getVerificationStatusClass(verificationStatus)}"
            >{getVerificationStatusText(verificationStatus)}</span
          >
        {/if}
      </div>
      <p class="row-detail">
        {#if isHackclubLinked}
          Connected{#if user.hackclub_id}&nbsp;·&nbsp;<span class="mono">{user.hackclub_id}</span>{/if}
        {:else}
          Not connected. Connect it to create spaces.
        {/if}
      </p>
    </div>
  </div>
  <div class="row-actions">
    {#if isHackclubLinked}
      <button class="btn btn-secondary" onclick={refreshVerification} disabled={hackclubLoading}>
        {hackclubLoading ? 'Refreshing…' : 'Refresh status'}
      </button>
    {:else}
      <button class="btn btn-primary" onclick={linkHackClub} disabled={hackclubLoading}>
        {hackclubLoading ? 'Redirecting…' : 'Connect Hack Club'}
      </button>
    {/if}
  </div>
  {#if isHackclubLinked && !VERIFIED_STATUSES.includes(verificationStatus)}
    <p class="notice notice-warning row-full">
      Your Hack Club account isn't verified yet, so you can't create spaces. Finish verifying at
      <a href="https://auth.hackclub.com" target="_blank" rel="noopener noreferrer">auth.hackclub.com</a>, then refresh
      your status here.
    </p>
  {/if}
  {#if hackclubMessage}<p class="notice notice-success row-full" role="status">{hackclubMessage}</p>{/if}
  {#if hackclubError}<p class="notice notice-error row-full" role="alert">{hackclubError}</p>{/if}
</div>

<style>
  .mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: var(--font-size-sm);
  }
</style>
