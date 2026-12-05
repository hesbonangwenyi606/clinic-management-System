'use client';
import Portal from '../../../features/portal/portal';
import { useSession } from '../../../features/auth/session-provider';
export default function PortalPage() {
  const { user, signOut, updateProfilePhoto, finishPasswordChange } =
    useSession();
  if (!user || user.role !== 'PATIENT') return null;
  return (
    <Portal
      userId={user.id}
      photo={user.profilePhoto}
      onSignOut={signOut}
      onPhotoChanged={updateProfilePhoto}
      onPasswordChanged={finishPasswordChange}
    />
  );
}
