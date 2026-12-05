import { useEffect, useState } from "react";
import { useContacts, useResolvedUsername } from "../../queries/contacts";
import { useConversation, useMarkConversationAsRead, useSendMessage, useSyncMessages } from "../../queries/messaging";
import {
  useAcceptIncomingInvite,
  useAliasContacts,
  useAliasConversation,
  useDeclineIncomingInvite,
  useDeleteAliasContact,
  useIncomingInvites,
  useMarkAliasConversationRead,
  useRenameAliasContact,
  useSendAliasMessage,
} from "../../queries/alias";
import { useChatUiStore } from "../../stores/chatUiStore";
import { useWindowActive } from "../../hooks/useWindowActive";
import { avatarColor, formatWalletAddress, initials } from "../../lib/format";
import { MessageBubble } from "./MessageBubble";
import "./chat.css";

export function ChatWindow() {
  const selectedWallet = useChatUiStore((s) => s.selectedWallet);
  const selectedAliasContactId = useChatUiStore((s) => s.selectedAliasContactId);
  const selectedIncomingInviteRef = useChatUiStore((s) => s.selectedIncomingInviteRef);
  const clearSelection = useChatUiStore((s) => s.clearSelection);
  const selectAliasContact = useChatUiStore((s) => s.selectAliasContact);
  const openContactProfileModal = useChatUiStore((s) => s.openContactProfileModal);
  const leftPanel = useChatUiStore((s) => s.leftPanel);

  const { data: contacts = [] } = useContacts();
  const contact = contacts.find((c) => c.walletAddress === selectedWallet) ?? null;
  // A username claim is on-chain, global state — resolve it even if this
  // wallet was never manually added as a contact, same reasoning as
  // `ContactsSidebar`'s `ConversationRow`.
  const { data: resolvedUsername } = useResolvedUsername(selectedWallet ?? "", selectedWallet !== null && !contact?.username);

  const { data: aliasContacts = [] } = useAliasContacts();
  const aliasContact = aliasContacts.find((c) => c.contactId === selectedAliasContactId) ?? null;

  const { data: incomingInvites = [] } = useIncomingInvites();
  const incomingInvite = incomingInvites.find((i) => i.inviteRef === selectedIncomingInviteRef) ?? null;

  const { data: messages = [] } = useConversation(selectedWallet);
  const { data: aliasMessages = [] } = useAliasConversation(selectedAliasContactId);
  const sendMessage = useSendMessage();
  const sendAliasMessage = useSendAliasMessage();
  const markAsRead = useMarkConversationAsRead();
  const markAliasAsRead = useMarkAliasConversationRead();
  const renameAliasContact = useRenameAliasContact();
  const deleteAliasContact = useDeleteAliasContact();
  const syncMessages = useSyncMessages();
  const acceptIncomingInvite = useAcceptIncomingInvite();
  const declineIncomingInvite = useDeclineIncomingInvite();

  const windowActive = useWindowActive();

  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState("");

  useEffect(() => {
    if (selectedWallet) {
      if (windowActive) markAsRead.mutate(selectedWallet);
      // Opening a conversation is exactly when staleness is most visible —
      // don't make the user wait out the rest of the 8s background poll
      // interval (or reach for the heavier "Force resync" in Settings) just
      // because they happened to open the chat between ticks.
      syncMessages.mutate(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWallet]);

  // **Bug fixed 2026-09-01**: the effect above only fires on `selectedWallet`
  // *changing* — a message that arrives from the background poll while this
  // exact conversation is already open never got marked read at all, so the
  // sidebar's unread badge kept climbing the whole time the user was
  // actively looking at the chat, only clearing once they left and
  // re-entered. Re-running `markAsRead` whenever the message list itself
  // changes (not just on open) covers that case too — cheap and idempotent,
  // `mark_as_read`'s SQL only touches rows that are still unread.
  //
  // **Gated on `windowActive` (2026-12-05)**: without it, the same re-run
  // also fired while the window was hidden to tray / minimized / behind
  // another app, so a message arriving in the open conversation was marked
  // read the instant the background poll refetched it — the Dock/taskbar
  // badge never got a non-zero count for it. `windowActive` in the deps
  // means returning to the window marks whatever arrived meanwhile.
  useEffect(() => {
    if (windowActive && selectedWallet && messages.length > 0) {
      markAsRead.mutate(selectedWallet);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWallet, messages.length, windowActive]);

  useEffect(() => {
    if (windowActive && selectedAliasContactId) markAliasAsRead.mutate(selectedAliasContactId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAliasContactId]);

  // Same fix as the wallet-DM effect above, same reason: mark-as-read only
  // used to fire on open, not on new messages arriving while already open.
  // Same `windowActive` gate too.
  useEffect(() => {
    if (windowActive && selectedAliasContactId && aliasMessages.length > 0) {
      markAliasAsRead.mutate(selectedAliasContactId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAliasContactId, aliasMessages.length, windowActive]);

  async function handleSend() {
    if (!draft.trim()) return;
    const text = draft;
    setDraft("");
    setError(null);
    try {
      if (selectedAliasContactId) {
        await sendAliasMessage.mutateAsync({ contactId: selectedAliasContactId, plaintext: text });
      } else if (selectedWallet) {
        await sendMessage.mutateAsync({ recipientWallet: selectedWallet, plaintext: text, recipientUsername: contact?.username ?? undefined });
      } else {
        return;
      }
    } catch (e) {
      setError(String(e));
      setDraft(text);
    }
  }

  function handleDeleteAliasContact() {
    if (!selectedAliasContactId) return;
    deleteAliasContact.mutate(selectedAliasContactId);
    clearSelection();
  }

  function submitRename() {
    if (!selectedAliasContactId || !renameInput.trim()) return;
    renameAliasContact.mutate({ contactId: selectedAliasContactId, label: renameInput.trim() });
    setRenaming(false);
  }

  async function handleAcceptInvite() {
    if (!selectedIncomingInviteRef) return;
    setError(null);
    try {
      const contact = await acceptIncomingInvite.mutateAsync({ inviteRef: selectedIncomingInviteRef });
      // Land directly on the now-established contact — this is the moment
      // the composer should appear, replacing the Accept/Decline buttons.
      selectAliasContact(contact.contactId);
    } catch (e) {
      setError(String(e));
    }
  }

  function handleDeclineInvite() {
    if (!selectedIncomingInviteRef) return;
    declineIncomingInvite.mutate(selectedIncomingInviteRef);
    clearSelection();
  }

  if (!selectedWallet && !selectedAliasContactId && !selectedIncomingInviteRef) {
    return (
      <div className="chat-window">
        <div className="chat-window__empty">
          <p>{leftPanel === "contacts" ? "Select a contact to view their profile." : "Select a contact to start chatting."}</p>
        </div>
      </div>
    );
  }

  const isAlias = selectedAliasContactId !== null;
  const isIncoming = selectedIncomingInviteRef !== null;
  const displayName = !isAlias && !isIncoming ? (contact?.username ?? resolvedUsername ?? null) : null;
  const headerName = isIncoming
    ? (incomingInvite?.peerUsername ?? (incomingInvite ? formatWalletAddress(incomingInvite.peerWallet) : "Alias invitation"))
    : isAlias
      ? (aliasContact?.label ?? "Alias chat")
      : (displayName ?? formatWalletAddress(selectedWallet as string));
  const activeMessages = isAlias ? aliasMessages : messages;
  const sending = isAlias ? sendAliasMessage.isPending : sendMessage.isPending;

  return (
    <div className="chat-window">
      <div className="chat-window__header">
        <div>
          {!isAlias && !isIncoming ? (
            <button className="chat-window__header-identity" onClick={() => openContactProfileModal(selectedWallet as string)}>
              {displayName ? (
                <span className="chat-window__header-avatar" style={{ background: avatarColor(selectedWallet as string) }}>
                  {initials(displayName)}
                </span>
              ) : (
                <span className="chat-window__header-avatar chat-window__header-avatar--dm">DM</span>
              )}
              <span className="chat-window__header-name">{headerName}</span>
            </button>
          ) : (
            <p className="chat-window__header-name">{headerName}</p>
          )}
          {isAlias && <p className="chat-window__header-address">Alias contact — no wallet identity shared</p>}
        </div>
        {isAlias && !renaming && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <button
              className="btn btn--text"
              onClick={() => {
                setRenameInput(aliasContact?.label ?? "");
                setRenaming(true);
              }}
            >
              Rename
            </button>
            <button className="btn btn--text" onClick={handleDeleteAliasContact}>
              Delete
            </button>
          </div>
        )}
        {isAlias && renaming && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <input className="settings-input" value={renameInput} onChange={(e) => setRenameInput(e.target.value)} />
            <button className="btn btn--text" onClick={submitRename}>
              Save
            </button>
            <button className="btn btn--text" onClick={() => setRenaming(false)}>
              Cancel
            </button>
          </div>
        )}
      </div>

      <div className="chat-window__messages">
        {isIncoming ? (
          <p className="chat-window__empty" style={{ margin: "auto" }}>
            Accept to start exchanging messages, or decline to dismiss this invitation.
          </p>
        ) : (
          activeMessages.map((m) => <MessageBubble key={m.id} message={m} />)
        )}
      </div>

      {error && (
        <p className="pin-pad__error" style={{ padding: "0 20px" }}>
          {error}
        </p>
      )}

      {isIncoming ? (
        <div className="chat-window__composer">
          <button
            className="chat-window__send-btn"
            onClick={handleAcceptInvite}
            disabled={acceptIncomingInvite.isPending}
            style={{ flex: 1 }}
          >
            Accept
          </button>
          <button
            className="btn btn--text"
            onClick={handleDeclineInvite}
            disabled={declineIncomingInvite.isPending}
            style={{ flex: 1 }}
          >
            Decline
          </button>
        </div>
      ) : (
        <div className="chat-window__composer">
          <textarea
            className="chat-window__composer-input"
            placeholder="Type a message…"
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          <button className="chat-window__send-btn" onClick={handleSend} disabled={sending || !draft.trim()}>
            Send
          </button>
        </div>
      )}
    </div>
  );
}
