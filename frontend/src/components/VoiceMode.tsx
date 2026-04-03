import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, X } from 'lucide-react';
import './VoiceMode.css';

interface Props {
  isSpeaking: boolean;
  isUserSpeaking: boolean;
  lastMessage: string;
  onUserSpeech: (text: string) => void;
  onClose: () => void;
}

export default function VoiceMode({ isSpeaking, isUserSpeaking, lastMessage, onUserSpeech, onClose }: Props) {
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();

  useEffect(() => {
    // Initialize Web Speech API for STT
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = false;
      recognitionRef.current.lang = 'en-US';

      recognitionRef.current.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        onUserSpeech(transcript);
        setIsListening(false);
      };

      recognitionRef.current.onerror = (event: any) => {
        console.error('Speech recognition error', event.error);
        setIsListening(false);
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
      };
    }

    return () => {
      if (recognitionRef.current) recognitionRef.current.stop();
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [onUserSpeech]);

  useEffect(() => {
    // Pulse animation logic
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    const animate = () => {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      const centerX = canvas.width / 2;
      const centerY = canvas.height / 2;

      // AI Circle (Left)
      const aiBaseRadius = 60;
      const aiPulse = isSpeaking ? Math.sin(frame * 0.2) * 15 : Math.sin(frame * 0.05) * 5;
      const aiRadius = aiBaseRadius + aiPulse;

      ctx.beginPath();
      const aiGradient = ctx.createRadialGradient(centerX - 100, centerY, 10, centerX - 100, centerY, aiRadius);
      aiGradient.addColorStop(0, '#3b82f6');
      aiGradient.addColorStop(1, '#1d4ed8');
      ctx.fillStyle = aiGradient;
      ctx.arc(centerX - 100, centerY, aiRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = isSpeaking ? 30 : 10;
      ctx.shadowColor = '#3b82f6';
      
      // User Circle (Right)
      const userBaseRadius = 60;
      const userPulse = isListening ? Math.sin(frame * 0.2) * 15 : Math.sin(frame * 0.05) * 5;
      const userRadius = userBaseRadius + userPulse;

      ctx.beginPath();
      const userGradient = ctx.createRadialGradient(centerX + 100, centerY, 10, centerX + 100, centerY, userRadius);
      userGradient.addColorStop(0, '#ec4899');
      userGradient.addColorStop(1, '#be185d');
      ctx.fillStyle = userGradient;
      ctx.arc(centerX + 100, centerY, userRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = isListening ? 30 : 10;
      ctx.shadowColor = '#ec4899';

      // Wave connecting them if active
      if (isSpeaking || isListening) {
        ctx.beginPath();
        ctx.strokeStyle = '#ffffff55';
        ctx.lineWidth = 2;
        ctx.moveTo(centerX - 40, centerY);
        for (let x = centerX - 40; x <= centerX + 40; x++) {
          const y = centerY + Math.sin((x + frame * 5) * 0.1) * (isSpeaking || isListening ? 10 : 2);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      animationRef.current = requestAnimationFrame(animate);
    };

    animate();
    return () => cancelAnimationFrame(animationRef.current!);
  }, [isSpeaking, isListening]);

  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    } else {
      window.speechSynthesis.cancel(); // Stop AI if user wants to speak
      recognitionRef.current?.start();
      setIsListening(true);
    }
  };

  return (
    <div className="voice-mode-overlay">
      <div className="voice-mode-content">
        <button className="voice-close-btn" onClick={onClose}><X size={24} /></button>
        
        <canvas ref={canvasRef} width={600} height={400} className="voice-canvas" />
        
        <div className="voice-labels">
          <div className="voice-label-ai">
            <Volume2 className={isSpeaking ? 'active' : ''} />
            <span>AI Agent</span>
          </div>
          <div className="voice-label-user">
            <Mic className={isListening ? 'active' : ''} />
            <span>You</span>
          </div>
        </div>

        <div className="voice-transcript">
          {isSpeaking ? (
            <p className="ai-speaking-text">{lastMessage}</p>
          ) : isListening ? (
            <p className="user-listening-text">Listening...</p>
          ) : (
            <p className="voice-prompt">Click the mic or just wait for AI...</p>
          )}
        </div>

        <div className="voice-controls">
          <button 
            className={`mic-btn ${isListening ? 'listening' : ''}`} 
            onClick={toggleListening}
          >
            {isListening ? <Mic size={32} /> : <MicOff size={32} />}
          </button>
        </div>
      </div>
    </div>
  );
}
