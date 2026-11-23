import { getMe } from "../lib/api/users.js";

class UserData {
    user = $state<{
        username: string,
        email: string,
        is_admin: boolean,
        is_superadmin: boolean,
        permissions: string[],
        viewing_as: { id: number, name: string }[] | null,
        has_hackatime_key: boolean,
        hackatime_available: boolean,
        hackatime_linked: boolean,
        hackatime_prompt: boolean,
        hackatime_needs_switch: boolean,
        hackclub_id: string,
        hackclub_verification_status: string,
        vscode_extensions: string,
        github_username: string | null,
        github_available: boolean,
        github_linked: boolean,
        github_reconnect: boolean
    }>()

    async refresh() {
        try {
            const json = await getMe()
            this.user = json.data
            return true
        } catch {
            return false
        }
    }

    async viewAs(roleIds: number[]) {
        const secure = window.location.protocol === "https:" ? "; Secure" : ""
        document.cookie = `view_as=${roleIds.join(",")}; path=/; SameSite=Strict${secure}`
        return this.refresh()
    }

    async stopViewing() {
        document.cookie = "view_as=; path=/; max-age=0; SameSite=Strict"
        return this.refresh()
    }
}


export const userData = new UserData()