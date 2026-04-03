/**
 * Curiosity Engine - Markdown Message Renderer
 *
 * Renders assistant messages as parsed markdown with code block styling,
 * image zoom support, and video link highlights.
 */
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { ExternalLink, PlayCircle, ZoomIn } from 'lucide-react';
import './MarkdownMessage.css';

interface Props {
    content: string;
    role: 'user' | 'assistant' | 'system';
}

export default function MarkdownMessage({ content, role }: Props) {
    if (role === 'user') {
        return <>{content}</>;
    }

        <div className="markdown-content">
            <ReactMarkdown
                components={{
                    code({ className, children, ...props }) {
                        const match = /language-(\w+)/.exec(className || '');
                        const isBlock = match || (typeof children === 'string' && children.includes('\n'));
                        if (isBlock) {
                            return (
                                <pre className="code-block">
                                    <code className={className} {...props}>
                                        {children}
                                    </code>
                                </pre>
                            );
                        }
                        return (
                            <code className="inline-code" {...props}>
                                {children}
                            </code>
                        );
                    },
                    h1: ({ children }) => <h2 className="md-heading">{children}</h2>,
                    h2: ({ children }) => <h3 className="md-heading">{children}</h3>,
                    h3: ({ children }) => <h4 className="md-heading">{children}</h4>,
                    img: ({ src, alt }) => (
                        <div className="image-container" onClick={() => src && window.open(src, '_blank')}>
                            <img src={src} alt={alt} className="chat-image" />
                            <div className="image-overlay">
                                <ZoomIn size={24} />
                                <span>Click to zoom</span>
                            </div>
                        </div>
                    ),
                    a: ({ href, children }) => {
                        const isVideo = /youtube\.com|youtu\.be|vimeo\.com/.test(href || '');
                        if (isVideo) {
                            return (
                                <a href={href} target="_blank" rel="noreferrer" className="video-link">
                                    <PlayCircle size={16} />
                                    <span>{children}</span>
                                    <ExternalLink size={12} />
                                </a>
                            );
                        }
                        return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
                    }
                }}
            >
                {content}
            </ReactMarkdown>
        </div>
}
