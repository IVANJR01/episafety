import { useState, useRef, useEffect, useCallback } from "react";
import { MessageCircle, X, Send, Loader2, Bot, User, Minimize2, Maximize2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import ReactMarkdown from "react-markdown";
import { supabase } from "@/integrations/supabase/client";
import { cabecalhoDaSessao } from "@/lib/cabecalhoDaSessao";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface NRChatbotProps {
  embedded?: boolean;
}

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/nr-chatbot`;

const QUICK_QUESTIONS = [
  "Qual a carga horária mínima da NR-10?",
  "Quais EPIs são obrigatórios para eletricista?",
  "Qual a validade do treinamento NR-35?",
  "O que é PGR e quem precisa ter?",
];

export default function NRChatbot({ embedded = false }: NRChatbotProps) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const streamChat = useCallback(async (allMessages: Message[]) => {
    const resp = await fetch(CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await cabecalhoDaSessao(supabase, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)),
      },
      body: JSON.stringify({ messages: allMessages }),
    });

    if (!resp.ok || !resp.body) {
      const err = await resp.json().catch(() => ({ error: "Erro desconhecido" }));
      throw new Error(err.error || `Erro ${resp.status}`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let textBuffer = "";
    let assistantSoFar = "";
    let streamDone = false;

    while (!streamDone) {
      const { done, value } = await reader.read();
      if (done) break;
      textBuffer += decoder.decode(value, { stream: true });

      let newlineIndex: number;
      while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
        let line = textBuffer.slice(0, newlineIndex);
        textBuffer = textBuffer.slice(newlineIndex + 1);

        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (line.startsWith(":") || line.trim() === "") continue;
        if (!line.startsWith("data: ")) continue;

        const jsonStr = line.slice(6).trim();
        if (jsonStr === "[DONE]") {
          streamDone = true;
          break;
        }

        try {
          const parsed = JSON.parse(jsonStr);
          const content = parsed.choices?.[0]?.delta?.content as string | undefined;
          if (content) {
            assistantSoFar += content;
            setMessages(prev => {
              const last = prev[prev.length - 1];
              if (last?.role === "assistant") {
                return prev.map((m, i) => (i === prev.length - 1 ? { ...m, content: assistantSoFar } : m));
              }
              return [...prev, { role: "assistant", content: assistantSoFar }];
            });
          }
        } catch {
          textBuffer = line + "\n" + textBuffer;
          break;
        }
      }
    }

    // Final flush
    if (textBuffer.trim()) {
      for (let raw of textBuffer.split("\n")) {
        if (!raw) continue;
        if (raw.endsWith("\r")) raw = raw.slice(0, -1);
        if (raw.startsWith(":") || raw.trim() === "") continue;
        if (!raw.startsWith("data: ")) continue;
        const jsonStr = raw.slice(6).trim();
        if (jsonStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const content = parsed.choices?.[0]?.delta?.content as string | undefined;
          if (content) {
            assistantSoFar += content;
            setMessages(prev => {
              const last = prev[prev.length - 1];
              if (last?.role === "assistant") {
                return prev.map((m, i) => (i === prev.length - 1 ? { ...m, content: assistantSoFar } : m));
              }
              return [...prev, { role: "assistant", content: assistantSoFar }];
            });
          }
        } catch { /* ignore */ }
      }
    }
  }, []);

  const send = async (text?: string) => {
    const msg = text || input.trim();
    if (!msg || isLoading) return;

    const userMsg: Message = { role: "user", content: msg };
    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setInput("");
    setIsLoading(true);

    try {
      await streamChat(updatedMessages);
    } catch (e: any) {
      setMessages(prev => [...prev, { role: "assistant", content: `❌ ${e.message || "Erro ao conectar com a IA"}` }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const clearChat = () => {
    setMessages([]);
  };

  // ── Embedded mode: render inline ──
  if (embedded) {
    return (
      <div className="flex flex-col h-[600px]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b bg-primary/5">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
              <Bot className="w-4 h-4 text-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold">Assistente SST</p>
              <p className="text-[10px] text-muted-foreground">Especialista em NRs</p>
            </div>
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Beta</Badge>
          </div>
          {messages.length > 0 && (
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={clearChat} title="Limpar conversa">
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>

        {/* Messages */}
        <ScrollArea className="flex-1 p-4" ref={scrollRef}>
          {messages.length === 0 ? (
            <ChatEmpty onQuickQuestion={send} />
          ) : (
            <ChatMessages messages={messages} isLoading={isLoading} />
          )}
        </ScrollArea>

        {/* Input */}
        <ChatInput
          input={input}
          setInput={setInput}
          onSend={() => send()}
          onKeyDown={handleKeyDown}
          isLoading={isLoading}
          ref={textareaRef}
        />
      </div>
    );
  }

  // ── Floating mode ──
  if (!open) {
    return (
      <Button
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-50 h-14 w-14 rounded-full shadow-2xl bg-primary hover:bg-primary/90 p-0"
        title="Assistente de NRs"
      >
        <MessageCircle className="w-6 h-6" />
      </Button>
    );
  }

  return (
    <div className={`fixed z-50 bg-background border rounded-2xl shadow-2xl flex flex-col transition-all duration-300 ${
      expanded
        ? "inset-4 sm:inset-8"
        : "bottom-4 right-4 w-[380px] h-[560px] sm:w-[420px] sm:h-[600px]"
    }`}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b bg-primary/5 rounded-t-2xl">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
            <Bot className="w-4 h-4 text-primary" />
          </div>
          <div>
            <p className="text-sm font-semibold">Assistente SST</p>
            <p className="text-[10px] text-muted-foreground">Especialista em NRs</p>
          </div>
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Beta</Badge>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={clearChat} title="Limpar conversa">
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setExpanded(!expanded)}>
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setOpen(false)}>
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Messages */}
      <ScrollArea className="flex-1 p-4" ref={scrollRef}>
        {messages.length === 0 ? (
          <ChatEmpty onQuickQuestion={send} />
        ) : (
          <ChatMessages messages={messages} isLoading={isLoading} />
        )}
      </ScrollArea>

      {/* Input */}
      <ChatInput
        input={input}
        setInput={setInput}
        onSend={() => send()}
        onKeyDown={handleKeyDown}
        isLoading={isLoading}
        ref={textareaRef}
      />
    </div>
  );
}

// ── Sub-components ──

function ChatEmpty({ onQuickQuestion }: { onQuickQuestion: (q: string) => void }) {
  return (
    <div className="space-y-4">
      <div className="text-center space-y-2 py-4">
        <Bot className="w-12 h-12 mx-auto text-primary/30" />
        <p className="text-sm font-medium">Olá! Sou o assistente de SST.</p>
        <p className="text-xs text-muted-foreground">
          Tire dúvidas sobre NRs, EPIs, treinamentos e documentação de segurança do trabalho.
        </p>
      </div>
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground font-medium">Perguntas frequentes:</p>
        {QUICK_QUESTIONS.map((q, i) => (
          <button
            key={i}
            onClick={() => onQuickQuestion(q)}
            className="w-full text-left text-xs p-2.5 rounded-lg border hover:bg-muted/50 transition-colors"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

function ChatMessages({ messages, isLoading }: { messages: Message[]; isLoading: boolean }) {
  return (
    <div className="space-y-4">
      {messages.map((m, i) => (
        <div key={i} className={`flex gap-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
          {m.role === "assistant" && (
            <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-1">
              <Bot className="w-3 h-3 text-primary" />
            </div>
          )}
          <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${
            m.role === "user"
              ? "bg-primary text-primary-foreground"
              : "bg-muted"
          }`}>
            {m.role === "assistant" ? (
              <div className="prose prose-sm dark:prose-invert max-w-none [&>p]:mb-2 [&>ul]:mb-2 [&>ol]:mb-2 [&>table]:text-xs">
                <ReactMarkdown>{m.content}</ReactMarkdown>
              </div>
            ) : (
              <p className="whitespace-pre-wrap">{m.content}</p>
            )}
          </div>
          {m.role === "user" && (
            <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center shrink-0 mt-1">
              <User className="w-3 h-3 text-primary-foreground" />
            </div>
          )}
        </div>
      ))}
      {isLoading && messages[messages.length - 1]?.role === "user" && (
        <div className="flex gap-2">
          <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <Bot className="w-3 h-3 text-primary" />
          </div>
          <div className="bg-muted rounded-xl px-3 py-2">
            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
          </div>
        </div>
      )}
    </div>
  );
}

import { forwardRef } from "react";

interface ChatInputProps {
  input: string;
  setInput: (v: string) => void;
  onSend: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  isLoading: boolean;
}

const ChatInput = forwardRef<HTMLTextAreaElement, ChatInputProps>(
  ({ input, setInput, onSend, onKeyDown, isLoading }, ref) => (
    <div className="p-3 border-t">
      <div className="flex gap-2">
        <Textarea
          ref={ref}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Pergunte sobre NRs, EPIs, treinamentos..."
          className="min-h-[40px] max-h-[100px] resize-none text-sm"
          rows={1}
          disabled={isLoading}
        />
        <Button
          size="icon"
          onClick={onSend}
          disabled={!input.trim() || isLoading}
          className="shrink-0 h-10 w-10"
        >
          <Send className="w-4 h-4" />
        </Button>
      </div>
      <p className="text-[10px] text-muted-foreground text-center mt-1.5">
        IA pode cometer erros. Sempre verifique as NRs no site oficial do Gov.br.
      </p>
    </div>
  )
);
ChatInput.displayName = "ChatInput";
