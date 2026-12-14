import React, { useState, useRef, useEffect } from 'react';
import type { ChatMessage } from '../types/chatbot';
import { ChatMessageItem } from './ChatMessageItem';
import { QuickReplies } from './QuickReplies';
import LatticeLoader from '../../../components/ui/LatticeLoader';

interface ChatWindowProps {
  messages: ChatMessage[];
  isLoading: boolean;
  isStreaming: boolean;
  error?: string | null;
  suggestedActions: string[];
  userName?: string | null;
  isAuthenticated?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onSendMessage: (text: string) => void;
  onFeedback: (messageId: string | number, rating: 'thumbs_up' | 'thumbs_down', comment?: string) => void;
  onClearHistory: () => void;
  onDismissError?: () => void;
  onClose: () => void;
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  messages,
  isLoading,
  isStreaming,
  error,
  suggestedActions,
  userName,
  isAuthenticated,
  isExpanded = false,
  onToggleExpand,
  onSendMessage,
  onFeedback,
  onClearHistory,
  onDismissError,
  onClose,
}) => {
  const [inputText, setInputText] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming, isLoading, error, isExpanded]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [isExpanded]);

  useEffect(() => {
    if (!isExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isExpanded]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, isExpanded ? 140 : 100)}px`;
  }, [inputText, isExpanded]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSend = () => {
    const trimmed = inputText.trim();
    if (!trimmed || isLoading || isStreaming) return;
    onSendMessage(trimmed);
    setInputText('');
    setConfirmClear(false);
  };

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    onClearHistory();
    setConfirmClear(false);
  };

  const lastMessageId = messages.length > 0 ? messages[messages.length - 1].id : null;

  return (
    <div
      className={`pc-chat-shell ${
        isExpanded ? 'pc-chat-shell--expanded' : 'pc-chat-shell--compact'
      }`}
      role="region"
      aria-label={isExpanded ? 'PulseCare Full-Screen Healthcare Assistant' : 'PulseCare Healthcare Chat Widget'}
    >
      <header className="pc-chat-header">
        <div className="pc-chat-header-inner">
          <div className="pc-chat-header-left">
            <div className="pc-chat-brand">
              <div className="pc-chat-brand-mark" aria-hidden="true">
                <svg
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 12h3.5l2-5.5 3.5 11 2.5-5.5H21"
                  />
                </svg>
              </div>

              <div className="pc-chat-brand-text">
                <h1 className="pc-chat-brand-title">
                  <span>PulseCare Assistant</span>
                  <span className="pc-chat-verified-pill">Verified</span>
                </h1>
                <p className="pc-chat-brand-sub">Clinical triage &amp; care</p>
              </div>
            </div>
          </div>

          <div className="pc-chat-header-right">
            <span className="pc-chat-session-pill">
              <span
                className={`pc-chat-session-dot ${
                  isAuthenticated ? 'pc-chat-session-dot--auth' : ''
                }`}
              />
              {userName ? userName : isAuthenticated ? 'Patient session' : 'Guest mode'}
            </span>

            {onToggleExpand && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="pc-chat-expand-btn"
                title={isExpanded ? 'Minimize to compact widget' : 'Expand to full screen'}
                aria-label={isExpanded ? 'Minimize to compact widget' : 'Expand to full screen'}
              >
                {isExpanded ? (
                  <>
                    <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 9L4 4m0 0v4m0-4h4m7 5l5-5m0 0v4m0-4h-4M9 15l-5 5m0 0h4m-4 0v-4m11 0l5 5m0 0h-4m4 0v-4" />
                    </svg>
                    <span>Minimize</span>
                  </>
                ) : (
                  <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4m0 0h4M4 4l5 5m11-5h-4m4 0v4m0-4l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5h-4m4 0v-4m0 4l-5-5" />
                  </svg>
                )}
              </button>
            )}

            {confirmClear ? (
              <div className="pc-chat-confirm-clear">
                <button
                  type="button"
                  onClick={handleClearClick}
                  className="pc-chat-confirm-yes"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="pc-chat-confirm-no"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleClearClick}
                className="pc-chat-icon-btn"
                title="Clear conversation history"
                aria-label="Clear conversation history"
              >
                <svg
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
                <span className="pc-chat-clear-label">Clear chat</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="pc-chat-icon-btn pc-chat-close-btn"
              title="Close PulseCare Assistant"
              aria-label="Close PulseCare Assistant"
            >
              <svg
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div className="pc-chat-scroll">
        <div className="pc-chat-container">
          {isExpanded && (
            <div className="pc-chat-guidance-bar">
              <div className="pc-chat-guidance-left">
                <span className="pc-chat-guidance-badge">Verified directory</span>
                <p className="pc-chat-guidance-text">
                  Describe symptoms, find specialists, or look up hospital and medication details
                </p>
              </div>
              <span className="pc-chat-emergency-chip">
                Emergency: 112 / 911
              </span>
            </div>
          )}

          <div className="pc-chat-messages">
            {messages.map((msg) => (
              <ChatMessageItem
                key={msg.id}
                message={msg}
                onFeedback={onFeedback}
                isStreaming={isStreaming && msg.id === lastMessageId}
              />
            ))}
          </div>

          {isLoading && !isStreaming && (
            <div className="pc-loading-pill">
              <LatticeLoader
                label="Consulting PulseCare records"
                pattern="orbit"
                color="#0f766e"
                cellSize={5}
                gap={2}
                fontSize={13}
                showTimer={false}
              />
            </div>
          )}

          {error && (
            <div role="alert" className="pc-error-banner">
              <div>
                <strong>Connection issue:</strong> {error}
              </div>
              {onDismissError && (
                <button
                  type="button"
                  onClick={onDismissError}
                  className="pc-error-dismiss"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}

          <div ref={messagesEndRef} style={{ height: 8 }} />
        </div>
      </div>

      <footer className="pc-chat-dock">
        <div className="pc-chat-dock-inner">
          <QuickReplies
            suggestions={suggestedActions}
            onSelect={(actionText) => onSendMessage(actionText)}
            disabled={isLoading || isStreaming}
          />

          <div className="pc-input-box">
            <textarea
              ref={inputRef}
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about doctors, symptoms, or medicines"
              disabled={isLoading || isStreaming}
              className="pc-textarea"
              aria-label="Message Input"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!inputText.trim() || isLoading || isStreaming}
              className="pc-send-btn"
              aria-label="Send message"
            >
              <span className="pc-send-label">
                {isLoading || isStreaming ? 'Sending' : 'Send'}
              </span>
              <svg
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6l6 6-6 6" />
              </svg>
            </button>
          </div>

          <p className="pc-disclaimer">
            Informational guidance only. In an emergency, call 112 (India) or 911.
          </p>
        </div>
      </footer>
    </div>
  );
};
