import { getMe } from '../lib/api/users.js';

/**
 * @typedef {object} User
 * @property {string} username
 * @property {'choose' | 'can_change' | 'locked'} username_state
 * @property {string} email
 * @property {{ ok: boolean, via?: string, reason?: 'needs_hackclub' | 'needs_verification', verification_status?: string | null, event?: { name: string, until: string | null } | null }} access
 * @property {string | null} slack_display_name
 * @property {string | null} slack_avatar_url
 * @property {boolean} is_admin
 * @property {boolean} is_superadmin
 * @property {string[]} permissions
 * @property {{ id: number, name: string }[] | null} viewing_as
 * @property {boolean} has_hackatime_key
 * @property {boolean} hackatime_available
 * @property {boolean} hackatime_linked
 * @property {boolean} hackatime_prompt
 * @property {boolean} hackatime_needs_switch
 * @property {string} hackclub_id
 * @property {string} hackclub_verification_status
 * @property {string} vscode_extensions
 * @property {string | null} theme
 * @property {{ name: string, display_name: string, role: 'leader' | 'member' } | null} club
 * @property {string | null} github_username
 * @property {boolean} github_available
 * @property {boolean} github_linked
 * @property {boolean} github_reconnect
 * @property {{ id: number, name: string }[]} [grantable_roles]
 */

class UserData {
  /** @type {User | undefined} */
  user = $state();
  unreachable = false;

  async refresh() {
    try {
      const json = await getMe();
      this.user = json.data;
      this.unreachable = false;
      return true;
    } catch (err) {
      this.unreachable = err?.status !== 401;
      return false;
    }
  }

  /** @param {number[]} roleIds */
  async viewAs(roleIds) {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `view_as=${roleIds.join(',')}; path=/; SameSite=Strict${secure}`;
    return this.refresh();
  }

  async stopViewing() {
    document.cookie = 'view_as=; path=/; max-age=0; SameSite=Strict';
    return this.refresh();
  }
}

export const userData = new UserData();
