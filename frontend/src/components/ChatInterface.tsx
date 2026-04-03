/**
 * Curiosity Engine - Chat Interface
 *
 * Drives the ADK multi-agent pipeline via the bridge server.
 * Supports IDK (expands sub-topics), IKnow (skip subtree), free-text answers.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Send, HelpCircle, CheckCircle, Loader2, Sparkles, Volume2, Mic, MessageSquare, Copy, Edit2, Paperclip } from 'lucide-react';
import type { ChatMessage, PipelineStage, PipelineStats } from '../types';
import MarkdownMessage from './MarkdownMessage';
import BranchBreadcrumb from './BranchBreadcrumb';
import RoadmapLoading from './RoadmapLoading';
import VoiceMode from './VoiceMode';
import './ChatInterface.css'; // Assuming we need to add some styles here
import {
    startSession,
    sendMessage,
    sendIDontKnow,
    sendIKnowThis,
    getSessionStatus,
    getChatHistory,
    getProgress,
    editMessage,
    uploadFile,
    RateLimitError,
    SessionLimitError,
    MessageLimitError,
} from '../services/api';
import type { Toast } from '../types';

interface Props {
    onSessionStart?: (sessionId: string, topic: string) => void;
    onGraphUpdate?: () => void;
    onNodeChange?: (nodeId: string | null) => void;
    chatRefreshTrigger?: number;
    addToast?: (message: string, type: Toast['type']) => void;
    joinRequest?: { sessionId: string; topic: string } | null;
}

const STAGE_LABELS: Record<string, string> = {
    planning: 'ADK agents researching + building knowledge tree...',
    ready:    'Ready!',
    failed:   'Something went wrong.',
};

const RATE_LIMIT_MSG =
    'Gemini rate limit reached — please wait ~1 minute and try again. For further queries contact virajbhatia.personal@gmail.com';

const SESSION_LIMIT_MSG =
    'To avoid too many requests and suppress the billing amount, limits are set: maximum 10 active chats reached. Please delete an existing chat to start a new one.';

const MESSAGE_LIMIT_MSG =
    'To avoid too many requests and suppress the billing amount, limits are set: maximum 40 messages per chat reached. Start a new chat to continue learning.';

export default function ChatInterface({ onSessionStart, onGraphUpdate, onNodeChange, chatRefreshTrigger, addToast, joinRequest }: Props) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const [topic, setTopic] = useState('');
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [isResearching, setIsResearching] = useState(false);
    const [requiresAnswer, setRequiresAnswer] = useState(false);
    const [pipelineMsg, setPipelineMsg] = useState('');
    const [pipelinePct, setPipelinePct] = useState(0);
    const [pipelineStage, setPipelineStage] = useState<PipelineStage>('planning');
    const [pipelineStats, setPipelineStats] = useState<PipelineStats>({});
    const [currentBranch, setCurrentBranch] = useState<string[]>([]);
    const [isVoiceMode, setIsVoiceMode] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [editingMessageIndex, setEditingMessageIndex] = useState<number | null>(null);
    const [editInput, setEditInput] = useState('');
    const [isUploading, setIsUploading] = useState(false);
    const [attachedFile, setAttachedFile] = useState<string | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(scrollToBottom, [messages]);

    useEffect(() => {
        return () => {
            if (pollingRef.current) clearInterval(pollingRef.current);
        };
    }, []);

    // Refresh chat history when chatRefreshTrigger changes (e.g. after jump)
    useEffect(() => {
        if (!sessionId || !chatRefreshTrigger) return;
        (async () => {
            try {
                const history = await getChatHistory(sessionId);
                if (history.messages && history.messages.length > 0) {
                    setMessages(history.messages);
                    setRequiresAnswer(true);
                }
            } catch {
                // ignore
            }
        })();
    }, [chatRefreshTrigger, sessionId]);

    // Join an existing session from the sessions panel
    useEffect(() => {
        if (!joinRequest) return;
        const { sessionId: sid, topic: t } = joinRequest;
        setSessionId(sid);
        setTopic(t);
        setMessages([]);
        setIsResearching(false);
        setRequiresAnswer(false);
        (async () => {
            try {
                const history = await getChatHistory(sid);
                if (history.messages?.length) {
                    setMessages(history.messages);
                    setRequiresAnswer(true);
                }
                // Sync current node highlight from server state
                try {
                    const prog = await getProgress(sid);
                    if (prog.current_node_id) onNodeChange?.(prog.current_node_id);
                } catch { /* ignore */ }
                onSessionStart?.(sid, t);
                onGraphUpdate?.();
            } catch {
                // ignore
            }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [joinRequest?.sessionId]);

    // ── Poll status ─────────────────────────────────────────────────────────

    const startPolling = useCallback((sid: string) => {
        if (pollingRef.current) clearInterval(pollingRef.current);
        pollingRef.current = setInterval(async () => {
            try {
                const status = await getSessionStatus(sid);
                setPipelineMsg(STAGE_LABELS[status.stage] ?? status.message);
                setPipelinePct(status.progress_pct);
                setPipelineStage(status.stage as PipelineStage);
                if (status.stats) setPipelineStats(status.stats);

                if (status.stage === 'ready') {
                    clearInterval(pollingRef.current!);
                    pollingRef.current = null;
                    setIsResearching(false);
                    const history = await getChatHistory(sid);
                    if (history.messages?.length) {
                        setMessages(history.messages);
                        setRequiresAnswer(true);
                        // Auto-speak the last message if in voice mode
                        if (isVoiceMode) {
                            const lastMsg = history.messages[history.messages.length - 1];
                            if (lastMsg.role === 'assistant') handleSpeak(lastMsg.content);
                        }
                    }
                    // Sync current node highlight from server state
                    try {
                        const prog = await getProgress(sid);
                        if (prog.current_node_id) onNodeChange?.(prog.current_node_id);
                    } catch { /* ignore */ }
                    onGraphUpdate?.();
                } else if (status.stage === 'failed') {
                    clearInterval(pollingRef.current!);
                    pollingRef.current = null;
                    setIsResearching(false);
                    setMessages([{
                        role: 'assistant',
                        content: `**Error:** ${status.message || 'Pipeline failed.'}`,
                        timestamp: new Date().toISOString(),
                    }]);
                }
            } catch {
                // transient
            }
        }, 2000);
    }, [onGraphUpdate, isVoiceMode]);

    // ── Voice & TTS ─────────────────────────────────────────────────────────

    const handleSpeak = (text: string) => {
        if (!window.speechSynthesis) return;
        // Stop current speech
        window.speechSynthesis.cancel();

        // Remove markdown markers for cleaner reading
        const cleanText = text
            .replace(/[#*`_~]/g, '')
            .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
            .replace(/Click \*\*I Know This\*\* to advance to the next concept\./g, 'You can click I Know This to move forward.')
            .replace(/Click \*\*I Don't Know\*\* for a full walkthrough\./g, 'Click I Don\'t Know for more details.');

        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        
        // Try to find a nice English voice
        const voices = window.speechSynthesis.getVoices();
        const preferredVoice = voices.find(v => v.lang.startsWith('en') && v.name.includes('Google')) 
                             || voices.find(v => v.lang.startsWith('en'));
        if (preferredVoice) utterance.voice = preferredVoice;

        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);

        window.speechSynthesis.speak(utterance);
    };

    // ── Start session ───────────────────────────────────────────────────────

    const handleStartSession = async () => {
        if (!topic.trim()) return;
        setLoading(true);
        setIsResearching(true);
        setPipelineMsg(STAGE_LABELS.planning);
        setPipelinePct(10);
        try {
            const res = await startSession(topic.trim());
            setSessionId(res.session_id);
            onSessionStart?.(res.session_id, topic);
            startPolling(res.session_id);
        } catch (err) {
            setIsResearching(false);
            if (err instanceof SessionLimitError) {
                addToast?.(SESSION_LIMIT_MSG, 'warning');
            } else {
                setMessages([{
                    role: 'assistant',
                    content: `**Error:** ${err instanceof Error ? err.message : 'Failed'}. Is the server running on port 8000?`,
                    timestamp: new Date().toISOString(),
                }]);
            }
        } finally {
            setLoading(false);
        }
    };

    // ── Edit message ────────────────────────────────────────────────────────

    const handleEditMessage = async () => {
        if (!sessionId || !editInput.trim()) return;
        setLoading(true);
        setRequiresAnswer(false);
        const newText = editInput;
        setEditInput('');
        setEditingMessageIndex(null);

        try {
            const res = await editMessage(sessionId, newText);
            // Refresh history to get the updated conversation
            const history = await getChatHistory(sessionId);
            setMessages(history.messages);
            setRequiresAnswer(res.requires_answer);
            if (res.current_node_id) onNodeChange?.(res.current_node_id);
            onGraphUpdate?.();
        } catch (err) {
            addToast?.(`Failed to edit: ${err instanceof Error ? err.message : 'Error'}`, 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleCopy = (text: string) => {
        navigator.clipboard.writeText(text);
        addToast?.('Copied to clipboard!', 'info');
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!sessionId || !file) return;

        setIsUploading(true);
        try {
            const res = await uploadFile(sessionId, file);
            setAttachedFile(res.filename);
            addToast?.(`Uploaded ${res.filename}. Send a message to process it.`, 'info');
        } catch (err) {
            addToast?.(`Upload failed: ${err instanceof Error ? err.message : 'Error'}`, 'error');
        } finally {
            setIsUploading(false);
        }
    };

    // ── Send message ────────────────────────────────────────────────────────

    const handleSendMessage = async () => {
        if (!sessionId || !input.trim()) return;
        const userMsg: ChatMessage = {
            role: 'user', content: input, timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, userMsg]);
        setInput('');
        setAttachedFile(null);
        setLoading(true);
        setRequiresAnswer(false);
        try {
            const res = await sendMessage(sessionId, input);
            const newMsgs = res.messages.filter((m) => m.role !== 'user');
            setMessages((prev) => [...prev, ...newMsgs]);
            setRequiresAnswer(res.requires_answer);
            
            if (isVoiceMode && newMsgs.length > 0) {
                handleSpeak(newMsgs[newMsgs.length - 1].content);
            }

            if (res.current_node_id) onNodeChange?.(res.current_node_id);
            if (res.current_branch) setCurrentBranch(res.current_branch);
            onGraphUpdate?.();
        } catch (err) {
            if (err instanceof RateLimitError) {
                addToast?.(RATE_LIMIT_MSG, 'warning');
            } else if (err instanceof MessageLimitError) {
                addToast?.(MESSAGE_LIMIT_MSG, 'warning');
            } else {
                setMessages((prev) => [...prev, {
                    role: 'assistant',
                    content: `**Error:** ${err instanceof Error ? err.message : 'Failed'}`,
                    timestamp: new Date().toISOString(),
                }]);
            }
        } finally {
            setLoading(false);
        }
    };

    // ── IDK ─────────────────────────────────────────────────────────────────

    const handleIDontKnow = async () => {
        if (!sessionId) return;
        setLoading(true);
        setRequiresAnswer(false);
        setMessages((prev) => [...prev, {
            role: 'user', content: "I don't know about this yet.",
            timestamp: new Date().toISOString(),
        }]);
        try {
            const res = await sendIDontKnow(sessionId);
            setMessages((prev) => [...prev, ...res.messages]);
            setRequiresAnswer(res.requires_answer);
            if (res.current_node_id) onNodeChange?.(res.current_node_id);
            if (res.current_branch) setCurrentBranch(res.current_branch);
            onGraphUpdate?.();
        } catch (err) {
            if (err instanceof RateLimitError) {
                addToast?.(RATE_LIMIT_MSG, 'warning');
            } else if (err instanceof MessageLimitError) {
                addToast?.(MESSAGE_LIMIT_MSG, 'warning');
            } else {
                setMessages((prev) => [...prev, {
                    role: 'assistant',
                    content: `**Error:** ${err instanceof Error ? err.message : 'Failed'}`,
                    timestamp: new Date().toISOString(),
                }]);
            }
        } finally {
            setLoading(false);
        }
    };

    // ── IKnow ───────────────────────────────────────────────────────────────

    const handleIKnowThis = async () => {
        if (!sessionId) return;
        setLoading(true);
        setRequiresAnswer(false);
        setMessages((prev) => [...prev, {
            role: 'user', content: 'I already know this — skip ahead.',
            timestamp: new Date().toISOString(),
        }]);
        try {
            const res = await sendIKnowThis(sessionId);
            setMessages((prev) => [...prev, ...res.messages]);
            setRequiresAnswer(res.requires_answer);
            if (res.current_node_id) onNodeChange?.(res.current_node_id);
            if (res.current_branch) setCurrentBranch(res.current_branch);
            onGraphUpdate?.();
        } catch (err) {
            if (err instanceof RateLimitError) {
                addToast?.(RATE_LIMIT_MSG, 'warning');
            } else if (err instanceof MessageLimitError) {
                addToast?.(MESSAGE_LIMIT_MSG, 'warning');
            } else {
                setMessages((prev) => [...prev, {
                    role: 'assistant',
                    content: `**Error:** ${err instanceof Error ? err.message : 'Failed'}`,
                    timestamp: new Date().toISOString(),
                }]);
            }
        } finally {
            setLoading(false);
        }
    };

    // ── Render ──────────────────────────────────────────────────────────────

    return (
        <div className="chat-container">
            {/* Topic Search */}
            {!sessionId && (
                <div className="topic-search">
                    <div className="topic-search-inner">
                        <Sparkles className="topic-icon" size={28} />
                        <h1 className="topic-title">Curiosity Engine</h1>
                        <p className="topic-subtitle">
                            What do you want to learn today? Type any topic — the AI will
                            search Wikipedia and the web, build a knowledge tree, and teach
                            you adaptively.
                        </p>
                        <div className="topic-input-group">
                            <input
                                type="text"
                                id="topic-search"
                                name="topic"
                                className="topic-input"
                                placeholder='e.g. "binary search" or "photosynthesis"'
                                value={topic}
                                onChange={(e) => setTopic(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleStartSession()}
                                disabled={loading}
                            />
                            <button
                                className="topic-btn"
                                onClick={handleStartSession}
                                disabled={loading || !topic.trim()}
                            >
                                {loading ? <Loader2 className="spin" size={20} /> : <Send size={20} />}
                                <span>Start Learning</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Session active */}
            {sessionId && (
                <>
                    {isResearching && (
                        <RoadmapLoading
                            topic={topic}
                            stage={pipelineStage}
                            progressPct={pipelinePct}
                            message={pipelineMsg}
                            stats={pipelineStats}
                        />
                    )}

                    {!isResearching && currentBranch.length > 0 && (
                        <BranchBreadcrumb branch={currentBranch} />
                    )}

                    {!isResearching && (
                        <div className="voice-toggle-bar">
                            <button 
                                className={`mode-toggle ${isVoiceMode ? 'active' : ''}`}
                                onClick={() => setIsVoiceMode(!isVoiceMode)}
                            >
                                {isVoiceMode ? (
                                    <><MessageSquare size={16} /><span>Switch to Chat Mode</span></>
                                ) : (
                                    <><Mic size={16} /><span>Switch to Voice Mode</span></>
                                )}
                            </button>
                        </div>
                    )}

                    {!isResearching && !isVoiceMode && (
                        <div className="messages-area">
                            {messages.map((msg, i) => (
                                <div key={i} className={`message message-${msg.role}`}>
                                    <div className={`bubble bubble-${msg.role}`}>
                                        {editingMessageIndex === i ? (
                                            <div className="edit-box">
                                                <textarea 
                                                    className="edit-input"
                                                    value={editInput}
                                                    onChange={(e) => setEditInput(e.target.value)}
                                                    rows={3}
                                                />
                                                <div className="edit-actions">
                                                    <button onClick={() => setEditingMessageIndex(null)}>Cancel</button>
                                                    <button className="save-btn" onClick={handleEditMessage}>Save & Regenerate</button>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <MarkdownMessage content={msg.content} role={msg.role} />
                                                <div className="message-actions">
                                                    <button 
                                                        className="action-icon-btn" 
                                                        onClick={() => handleCopy(msg.content)}
                                                        title="Copy text"
                                                    >
                                                        <Copy size={14} />
                                                    </button>
                                                    {msg.role === 'assistant' && (
                                                        <button 
                                                            className="action-icon-btn" 
                                                            onClick={() => handleSpeak(msg.content)}
                                                            title="Read aloud"
                                                        >
                                                            <Volume2 size={14} />
                                                        </button>
                                                    )}
                                                    {msg.role === 'user' && i === messages.length - (messages[messages.length-1].role === 'assistant' ? 2 : 1) && (
                                                        <button 
                                                            className="action-icon-btn edit-btn" 
                                                            onClick={() => {
                                                                setEditingMessageIndex(i);
                                                                setEditInput(msg.content);
                                                            }}
                                                            title="Edit response"
                                                        >
                                                            <Edit2 size={14} />
                                                        </button>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ))}
                            {loading && (
                                <div className="message message-assistant">
                                    <div className="bubble bubble-assistant typing">
                                        <span className="dot" />
                                        <span className="dot" />
                                        <span className="dot" />
                                    </div>
                                </div>
                            )}
                            <div ref={messagesEndRef} />
                        </div>
                    )}

                    {!isResearching && (
                        <div className="input-area">
                            {requiresAnswer && (
                                <div className="action-buttons">
                                    <button className="idk-btn" onClick={handleIDontKnow} disabled={loading}>
                                        <HelpCircle size={16} />
                                        <span>I Don't Know</span>
                                    </button>
                                    <button className="iknow-btn" onClick={handleIKnowThis} disabled={loading}>
                                        <CheckCircle size={16} />
                                        <span>I Know This</span>
                                    </button>
                                </div>
                            )}
                            <div className="input-row">
                                <label className="upload-btn">
                                    <input 
                                        type="file" 
                                        style={{ display: 'none' }} 
                                        onChange={handleFileUpload} 
                                        disabled={isUploading || loading}
                                    />
                                    {isUploading ? <Loader2 className="spin" size={20} /> : <Paperclip size={20} />}
                                </label>
                                <textarea
                                    className="chat-input"
                                    placeholder={attachedFile ? `Context: ${attachedFile}. Type your question...` : "Type your answer or question..."}
                                    value={input}
                                    onChange={(e) => setInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSendMessage();
                                        }
                                    }}
                                    rows={1}
                                    disabled={loading}
                                />
                                <button
                                    className="send-btn"
                                    onClick={handleSendMessage}
                                    disabled={loading || (!input.trim() && !attachedFile)}
                                >
                                    {loading ? <Loader2 className="spin" size={20} /> : <Send size={18} />}
                                </button>
                            </div>
                        </div>
                    )}
                    {isVoiceMode && (
                        <VoiceMode 
                            isSpeaking={isSpeaking}
                            isUserSpeaking={false} // Will be handled inside VoiceMode for now
                            lastMessage={messages.length > 0 ? messages[messages.length - 1].content : ""}
                            onUserSpeech={(text) => {
                                setInput(text);
                                handleSendMessage();
                            }}
                            onClose={() => setIsVoiceMode(false)}
                        />
                    )}
                </>
            )}
        </div>
    );
}
