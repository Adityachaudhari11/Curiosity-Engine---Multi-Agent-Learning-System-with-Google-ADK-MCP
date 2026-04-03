import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, ArrowUp, Info } from 'lucide-react';
import { getGraphData, jumpToNode } from '../services/api';
import type { KnowledgeNode, MasteryLevel } from '../types';
import './VerticalHierarchy.css';

interface Props {
    sessionId: string;
    refreshTrigger?: number;
    onJump?: () => void;
}

const MASTERY_ICONS: Record<MasteryLevel, any> = {
    mastered: <CheckCircle2 size={20} className="icon-mastered" />,
    partial: <Circle size={20} className="icon-partial" />,
    unknown: <Circle size={20} className="icon-unknown" />,
    not_covered: <Circle size={20} className="icon-not-covered" />,
    skipped: <CheckCircle2 size={20} className="icon-skipped" />,
};

export default function VerticalHierarchy({ sessionId, refreshTrigger, onJump }: Props) {
    const [nodes, setNodes] = useState<KnowledgeNode[]>([]);
    const [loading, setLoading] = useState(true);
    const [hoveredNode, setHoveredNode] = useState<string | null>(null);

    useEffect(() => {
        if (!sessionId) return;
        (async () => {
            setLoading(true);
            try {
                const data = await getGraphData(sessionId);
                // Sort: Basic (depth 0/1) at bottom, Advanced (high depth) at top
                const sorted = [...data.nodes].sort((a, b) => b.depth_level - a.depth_level);
                setNodes(sorted);
            } catch (err) {
                console.error("Failed to fetch hierarchy", err);
            } finally {
                setLoading(false);
            }
        })();
    }, [sessionId, refreshTrigger]);

    const handleJump = async (nodeId: string) => {
        try {
            await jumpToNode(sessionId, nodeId);
            onJump?.();
        } catch (err) {
            console.error("Failed to jump", err);
        }
    };

    if (loading && nodes.length === 0) {
        return <div className="hierarchy-loading">Loading hierarchy...</div>;
    }

    return (
        <div className="vertical-hierarchy">
            <div className="hierarchy-header">
                <h3>Learning Path</h3>
                <span className="hierarchy-subtitle">Basic to Advanced</span>
            </div>
            
            <div className="hierarchy-list-wrapper">
                <div className="vertical-line"></div>
                {nodes.map((node, index) => (
                    <div 
                        key={node.id} 
                        className={`hierarchy-item ${node.mastery === 'mastered' ? 'mastered' : ''} ${node.id === hoveredNode ? 'hovered' : ''}`}
                        onMouseEnter={() => setHoveredNode(node.id)}
                        onMouseLeave={() => setHoveredNode(null)}
                        onClick={() => handleJump(node.id)}
                    >
                        <div className="hierarchy-marker">
                            {MASTERY_ICONS[node.mastery] || <Circle size={20} />}
                        </div>
                        <div className="hierarchy-content">
                            <div className="hierarchy-node-info">
                                <span className="node-name">{node.name}</span>
                                <span className="node-difficulty">Level {node.depth_level + 1}</span>
                            </div>
                            {hoveredNode === node.id && (
                                <div className="node-popover">
                                    <p>{node.definition}</p>
                                    <div className="node-action-hint">Click to learn this topic</div>
                                </div>
                            )}
                        </div>
                        {index === 0 && <div className="path-endpoint end-advanced"><ArrowUp size={12} /> Advanced</div>}
                        {index === nodes.length - 1 && <div className="path-endpoint end-basic">Foundations</div>}
                    </div>
                ))}
            </div>
        </div>
    );
}
