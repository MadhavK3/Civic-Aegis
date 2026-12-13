import React, { useRef, useEffect } from 'react';
import { Bot, User, Sparkles, PanelLeftOpen, Plus } from 'lucide-react';
import type { ChatMessage, ChatSession } from './AiChatSidebar';
import { MarkdownContent } from '../MarkdownContent';

export interface AiChatWindowProps {
  activeSession: ChatSession | null;
  isSidebarOpen: boolean;
  onOpenSidebar: () => void;
  onCreateNewChat: () => void;
  isTyping: boolean;
}

export const AiChatWindow: React.FC<AiChatWindowProps> = ({
  activeSession,
  isSidebarOpen,
  onOpenSidebar,
  onCreateNewChat,
  isTyping
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [activeSession?.messages, isTyping]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Top Chat Header Bar */}
      <div
        style={{
          padding: '12px 18px',
          borderBottom: '1px solid #f1f5f9',
          backgroundColor: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {!isSidebarOpen && (
            <button
              onClick={onOpenSidebar}
              style={{
                background: 'none',
                border: '1px solid #e6edf5',
                cursor: 'pointer',
                color: '#475569',
                padding: '6px',
                borderRadius: '8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease'
              }}
              title="Open chat history sidebar"
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = '#f1f5f9';
                e.currentTarget.style.color = '#0f172a';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = '#475569';
              }}
            >
              <PanelLeftOpen style={{ width: '16px', height: '16px' }} />
            </button>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Sparkles style={{ width: '15px', height: '15px', color: '#2563eb', flexShrink: 0 }} />
              <h3 style={{ fontSize: '14px', fontWeight: '700', color: '#0f172a', margin: 0, lineHeight: '1.2' }}>
                {activeSession?.title || 'CIVIC-AEGIS AI Assistant'}
              </h3>
            </div>
            <span style={{ fontSize: '11px', color: '#64748b', marginTop: '2px', lineHeight: '1.2' }}>
              Offline telemetry reasoning & safety assistant
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={onCreateNewChat}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '5px 10px',
              borderRadius: '5px',
              border: '1px solid #d5dfeb',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '11.5px',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            <Plus style={{ width: '13px', height: '13px' }} />
            <span>New Chat</span>
          </button>
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {activeSession?.messages.map((m: ChatMessage) => {
          const isUser = m.role === 'user';
          return (
            <div
              key={m.id}
              style={{
                display: 'flex',
                justifyContent: isUser ? 'flex-end' : 'flex-start',
                gap: '10px'
              }}
            >
              {!isUser && (
                <div
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '8px',
                    backgroundColor: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#2563eb',
                    flexShrink: 0
                  }}
                >
                  <Bot style={{ width: '16px', height: '16px' }} />
                </div>
              )}

              <div
                style={{
                  maxWidth: '75%',
                  padding: '12px 16px',
                  borderRadius: '8px',
                  backgroundColor: isUser ? '#0f2c4f' : '#f5f8fc',
                  color: isUser ? '#ffffff' : '#0f172a',
                  border: isUser ? 'none' : '1px solid #e6edf5',
                  fontSize: '12.5px',
                  lineHeight: '1.5'
                }}
              >
                <MarkdownContent content={m.content} isUser={isUser} />
                <div
                  style={{
                    fontSize: '9.5px',
                    color: isUser ? '#bfdbfe' : '#94a3b8',
                    marginTop: '6px',
                    textAlign: 'right'
                  }}
                >
                  {m.timestamp}
                </div>
              </div>

              {isUser && (
                <div
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '8px',
                    backgroundColor: '#f1f5f9',
                    border: '1px solid #d5dfeb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#475569',
                    flexShrink: 0
                  }}
                >
                  <User style={{ width: '16px', height: '16px' }} />
                </div>
              )}
            </div>
          );
        })}

        {isTyping && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                backgroundColor: '#eff6ff',
                border: '1px solid #bfdbfe',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#2563eb'
              }}
            >
              <Bot style={{ width: '16px', height: '16px' }} />
            </div>
            <div style={{ padding: '8px 14px', borderRadius: '8px', backgroundColor: '#f5f8fc', border: '1px solid #e6edf5', fontSize: '12px', color: '#64748b' }}>
              Evaluating telemetry across mesh nodes...
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>
    </div>
  );
};
