import { Upload } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { FormSection } from "@/components/form-section"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { FileUpload, FileUploadDropzone, FileUploadTrigger } from "@/components/ui/file-upload"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { profileHref, UserAvatar } from "@/components/user-avatar"
import { ApiError, api, errorMessage, type MyProfile } from "@/lib/api"

const BIO_MAX = 300
const AVATAR_MAX_BYTES = 2 << 20

async function uploadAvatar(file: File): Promise<MyProfile> {
  const response = await fetch("/api/panel/my/profile/avatar", {
    method: "POST",
    credentials: "same-origin",
    headers: { Accept: "application/json", "Content-Type": file.type || "application/octet-stream" },
    body: file,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(data?.error || `HTTP ${response.status}`, response.status)
  return data as MyProfile
}

/** Public profile settings: avatar, bio and stats visibility. */
export function PublicProfileForm({ onAvatarChange }: { onAvatarChange: (url?: string) => void }) {
  const [profile, setProfile] = useState<MyProfile | null>(null)
  const [bio, setBio] = useState("")
  const [showStats, setShowStats] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    api<MyProfile>("/api/panel/my/profile")
      .then((p) => {
        setProfile(p)
        setBio(p.bio)
        setShowStats(p.show_stats)
      })
      .catch((error) => toast.error(errorMessage(error)))
  }, [])

  function applied(next: MyProfile) {
    setProfile(next)
    onAvatarChange(next.avatar_url)
  }

  async function pickAvatar(file?: File) {
    if (!file) return
    setUploading(true)
    try {
      applied(await uploadAvatar(file))
      toast.success("Avatar updated")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  async function removeAvatar() {
    setUploading(true)
    try {
      applied(await api<MyProfile>("/api/panel/my/profile/avatar", { method: "DELETE" }))
      toast.success("Avatar removed")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const next = await api<MyProfile>("/api/panel/my/profile", { method: "PUT", body: { bio, show_stats: showStats } })
      setProfile(next)
      setBio(next.bio)
      setShowStats(next.show_stats)
      toast.success("Profile saved")
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  if (!profile) {
    return <Skeleton className="h-72 w-full" />
  }

  const dirty = bio !== profile.bio || showStats !== profile.show_stats

  return (
    <FormSection
      title="Public profile"
      description={
        <>
          What everyone sees at{" "}
          <a href={profileHref(profile.username)} className="text-foreground underline underline-offset-4">
            {profileHref(profile.username)}
          </a>
          .
        </>
      }
    >
      <form onSubmit={save}>
        <FieldGroup>
          <Field>
            <FieldTitle>Avatar</FieldTitle>
            <div className="flex flex-wrap items-center gap-4">
              <UserAvatar name={profile.username} src={profile.avatar_url} className="size-16" fallbackClassName="text-xl" />
              {/* Never keeps files: a picked image is sent at once. */}
              <FileUpload
                className="min-w-0 flex-1"
                aria-label="Avatar"
                accept="image/png,image/jpeg,image/gif"
                maxSize={AVATAR_MAX_BYTES}
                value={[]}
                disabled={uploading}
                onAccept={(files) => void pickAvatar(files[0])}
                onFileReject={(_, message) => toast.error(message)}
              >
                <FileUploadDropzone className="flex-row flex-wrap justify-center gap-x-3 gap-y-2 rounded-md border-input px-6 py-5">
                  {uploading ? <Spinner className="size-6" /> : <Upload className="size-6 text-muted-foreground max-sm:hidden" aria-hidden />}
                  <p className="text-sm">
                    <span className="max-sm:hidden">Drag and drop or </span>
                    <FileUploadTrigger className="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="max-sm:hidden">choose file</span>
                      <span className="sm:hidden">Choose file</span>
                    </FileUploadTrigger>{" "}
                    to upload
                  </p>
                </FileUploadDropzone>
              </FileUpload>
              {profile.avatar_url && (
                <Button type="button" variant="outline" disabled={uploading} onClick={() => void removeAvatar()}>
                  Remove avatar
                </Button>
              )}
            </div>
            <FieldDescription>PNG, JPEG or GIF up to 2 MB, cropped to a square.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="profile-bio">Bio</FieldLabel>
            <Textarea id="profile-bio" value={bio} maxLength={BIO_MAX} rows={4} placeholder="Tell other players about yourself" onChange={(e) => setBio(e.target.value)} />
            <FieldDescription className="flex justify-between">
              <span>Plain text, shown on your profile.</span>
              <span className="tabular-nums">
                {[...bio].length}/{BIO_MAX}
              </span>
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="profile-stats" checked={showStats} onCheckedChange={(on) => setShowStats(on === true)} />
            <FieldContent>
              <FieldLabel htmlFor="profile-stats">Show my stats</FieldLabel>
              <FieldDescription>Matches, ratings, time trials, games and friend codes. Your online status is always shown.</FieldDescription>
            </FieldContent>
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={!dirty || saving}>
              {saving && <Spinner />} Save profile
            </Button>
          </div>
        </FieldGroup>
      </form>
    </FormSection>
  )
}
