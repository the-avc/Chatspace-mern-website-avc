import React, { useContext, useState, useEffect, useRef } from 'react'
import { assets } from '../assets/assets';
import { formatTimestamp } from '../lib/utils';
import { askAI, fetchAiStatus, newRequestId } from '../lib/ai.js';
import { ChatContext } from '../../context/ChatContext';
import { AuthContext } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import { AiContext } from '../../context/AiContext.jsx';
import AiMessage from './AiMessage';

const AI_ID = import.meta.env.VITE_AI_ASSISTANT_ID;

const ChatContainer = () => {
  const { messages, selectedUser, setSelectedUser, sendMessage, getMessages, setMessages, typingUsers, sendTyping } = useContext(ChatContext);
  const { authUser, onlineUsers, axios, socket } = useContext(AuthContext);
  const { aiEnabled, setAiEnabled, handleToggleAi } = useContext(AiContext);

  const [input, setInput] = useState("");
  // The AI reply currently streaming in: { requestId, text } or null
  const [aiPending, setAiPending] = useState(null);
  const pendingIdRef = useRef(null);
  const isAiChat = selectedUser?._id === AI_ID;

  const scrollEnd = useRef(null);

  // --- Typing indicator (outgoing): "start" once, then "stop" after 3s without keystrokes
  const isTypingRef = useRef(false);
  const typingStopTimer = useRef(null);
  const selectedIdRef = useRef(null);

  const stopTyping = () => {
    clearTimeout(typingStopTimer.current);
    if (isTypingRef.current) {
      sendTyping(selectedIdRef.current, false);
      isTypingRef.current = false;
    }
  };

  const handleInputChange = (value) => {
    setInput(value);
    if (!selectedUser || isAiChat) return;
    if (!value.trim()) return stopTyping();
    if (!isTypingRef.current) {
      sendTyping(selectedUser._id, true);
      isTypingRef.current = true;
    }
    clearTimeout(typingStopTimer.current);
    typingStopTimer.current = setTimeout(stopTyping, 3000);
  };

  // Track the open chat; when it changes (or the component unmounts), stop typing to the old one
  useEffect(() => {
    selectedIdRef.current = selectedUser?._id ?? null;
    return () => stopTyping();
    // Only re-run when the open chat changes; stopTyping reads refs, so it's never stale
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUser?._id]);

  // Append streamed chunks to the placeholder bubble (ignores chunks from other tabs' requests)
  useEffect(() => {
    if (!socket) return;
    const handleChunk = ({ requestId, delta }) => {
      if (requestId !== pendingIdRef.current) return;
      setAiPending((prev) => (prev && prev.requestId === requestId ? { ...prev, text: prev.text + delta } : prev));
    };
    socket.on("ai:chunk", handleChunk);
    return () => socket.off("ai:chunk", handleChunk);
  }, [socket]);

  // Ask Alison: show the user's message right away, then stream the reply into a placeholder
  const sendToAi = async (text) => {
    if (!aiEnabled) {
      toast.error("AI is not available at the moment");
      return;
    }
    const requestId = newRequestId();
    const tempId = `temp-${requestId}`;
    pendingIdRef.current = requestId;
    setInput("");
    setMessages((prev) => [...prev, { _id: tempId, senderId: authUser._id, receiverId: AI_ID, text, createdAt: new Date().toISOString() }]);
    setAiPending({ requestId, text: "" });
    try {
      const response = await askAI(axios, { prompt: text, requestId });
      if (pendingIdRef.current !== requestId) return; // user switched chats meanwhile
      if (response?.success && response.userMessage && response.aiMessage) {
        // Swap the temporary bubble for the saved messages
        setMessages((prev) => [...prev.filter((m) => m._id !== tempId), response.userMessage, response.aiMessage]);
      }
    } catch (error) {
      if (pendingIdRef.current === requestId) {
        setMessages((prev) => prev.filter((m) => m._id !== tempId));
        setInput(text); // give the text back so the user can retry
        toast.error(error.response?.data?.message || 'AI service unavailable');
      }
    } finally {
      if (pendingIdRef.current === requestId) {
        pendingIdRef.current = null;
        setAiPending(null);
      }
    }
  };

  useEffect(() => {
    // Fetch initial AI status from server
    fetchAiStatus(axios).then(status => {
      if (typeof status === 'boolean') {
        setAiEnabled(status);
      }
    });
  }, []);


  // handle send message
  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!selectedUser) return;

    if (input.trim().length === 0) {
      toast.error("Please enter a message");
      return;
    }

    const text = input.trim();

    if (isAiChat) {
      if (aiPending) return; // one AI reply at a time
      await sendToAi(text);
      return;
    }
    stopTyping();
    await sendMessage({ text });
    setInput("");
  }

  //handle sending an image
  const handleSendImage = async (e) => {
    const file = e.target.files[0];

    // Basic validation
    if (!file || !selectedUser) {
      toast.error("Please select a file and user");
      return;
    }
    const maxSize = 5 * 1024 * 1024; // 5MB in bytes
    // File validation
    if (!file.type.startsWith("image/") || file.size > maxSize) {
      toast.error("Please select a valid image file within 5MB");
      e.target.value = null; // Reset input on invalid file
      return;
    }

    // Prevent image upload to AI assistant
    if (selectedUser._id === import.meta.env.VITE_AI_ASSISTANT_ID) {
      toast.error("Image upload is disabled for AI Assistant");
      e.target.value = null;
      return;
    }

    try {
      const loadingToast = toast.loading("Uploading image...");

      const formData = new FormData();
      formData.append('image', file);
      await sendMessage(formData);
      toast.success("Image sent successfully", { id: loadingToast });

    } catch (error) {
      console.error("Image upload error:", error);
      toast.error("Failed to upload image");
    } finally {
      e.target.value = null;
    }
  }

  useEffect(() => {
    if (!selectedUser) return;
    // Switching chats abandons any AI reply still streaming into the old one
    pendingIdRef.current = null;
    setAiPending(null);
    // Now AI assistant messages are also stored in DB, so fetch them like regular messages
    getMessages(selectedUser._id);
  }, [selectedUser]);

  useEffect(() => {
    // Scroll to bottom when user is selected or messages change
    if (selectedUser && scrollEnd.current && messages.length) {
      setTimeout(() => {
        scrollEnd.current?.scrollIntoView({ behavior: "smooth" });
      }, 100);
    }
  }, [selectedUser, messages]);

  // Keep the streaming reply in view (instant scroll, smooth would lag behind the text)
  useEffect(() => {
    if (aiPending) scrollEnd.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [aiPending]);


  return selectedUser ? (
    <div className='h-full overflow-hidden overscroll-none relative backdrop-blur-lg border border-white/20 rounded-xl sm:border-0 sm:rounded-none'>

      {/* -------------------HEADER-------------------------------------  */}
  <div className='flex items-center gap-2 py-2 mx-3 border-b border-stone-500'>
        <img
          src={selectedUser.profilePic || assets.avatar_icon}
          srcSet={`${selectedUser.profilePic || assets.avatar_icon} 1x, ${selectedUser.profilePic || assets.avatar_icon} 2x`}
          alt="userProfile"
          className='w-8 h-8 rounded-full object-cover'
          onClick={() => window.open(selectedUser.profilePic)}
        />

        <div className='flex-1 flex flex-col'>
          <div className='flex-1 text-white text-fluid-base flex items-center gap-2'
            title={String(selectedUser._id) === String(import.meta.env.VITE_ADMIN_ID) ? "Admin" : ""}>
            {selectedUser.fullName}
            {onlineUsers.includes(selectedUser._id) && <span className='w-2 h-2 rounded-full bg-green-500'></span>}
          </div>
          {typingUsers[selectedUser._id] ? (
            <span className='text-fluid-sm text-green-400 italic'>typing…</span>
          ) : (
            <span className='text-fluid-sm text-gray-400 italic'>{selectedUser.bio}</span>
          )}
        </div>


        {/* Admin-only AI toggle */}
        {authUser && String(authUser._id) === String(import.meta.env.VITE_ADMIN_ID) && String(selectedUser._id) === String(import.meta.env.VITE_AI_ASSISTANT_ID) && (
          <div className='flex items-center gap-2 text-sm text-white'>
            <button
              className={`px-2 py-1 rounded ${aiEnabled ? 'bg-green-500' : 'bg-gray-600'}`}
              onClick={handleToggleAi}
              title={aiEnabled ? 'Disable AI' : 'Enable AI'}
            >
              {aiEnabled ? 'On' : 'Off'}
            </button>
          </div>
        )}

        <i className="fi fi-br-cross text-white cursor-pointer"
          onClick={() => setSelectedUser(null)}
        ></i>
      </div>

      {/* -------------------CHAT AREA-------------------------------------  */}
      <div className='flex flex-col h-[calc(100%-120px)] overflow-y-scroll p-4 pb-6 space-y-3'>
        {messages.map((msg, index) => {
          const isCurrentUser = msg.senderId === authUser._id;
          return (
            <div key={msg._id || index} className={`flex gap-2 ${isCurrentUser ? 'justify-end' : 'justify-start'}`}>
              {/* Profile picture for received messages */}
              {!isCurrentUser && (
                <img
                  src={selectedUser?.profilePic || assets.avatar_icon}
                  alt=""
                  className='w-8 h-8 rounded-full object-cover flex-shrink-0 mt-auto'
                />
              )}

              <div className={`flex flex-col ${isCurrentUser ? 'items-end' : 'items-start'}`}>
                {msg.image && (
                  <img src={msg.image} alt="msgImg" className='max-w-[230px] border border-gray-700 rounded-lg overflow-hidden mb-2 cursor-pointer'
                    onClick={() => window.open(msg.image)}
                  />
                )}
                {msg.text && (msg.senderId === AI_ID ? (
                  <div className='max-w-[85%] sm:max-w-[440px] p-3 rounded-2xl rounded-bl-md text-fluid-sm bg-[#8185B2]/20 text-white'>
                    <AiMessage text={msg.text} />
                  </div>
                ) : (
                  <div className={`max-w-[280px] p-3 rounded-2xl text-fluid-sm whitespace-pre-wrap break-words ${isCurrentUser
                    ? 'bg-[#635FC7] text-white rounded-br-md'
                    : 'bg-[#8185B2]/20 text-white rounded-bl-md'
                    }`}>
                    {msg.text}
                  </div>
                ))}
                <p className='text-fluid-xs text-gray-400 mt-1 px-2 flex items-center gap-1'>
                  {formatTimestamp(msg.createdAt)}
                  {/* Read receipt on our own messages (not in the AI chat, where everything is instantly read) */}
                  {isCurrentUser && !isAiChat && (
                    <span className={msg.seen ? 'text-sky-400' : 'text-gray-400'}
                      title={msg.seen ? 'Seen' : 'Sent'} aria-label={msg.seen ? 'Seen' : 'Sent'}>
                      {msg.seen ? '✓✓' : '✓'}
                    </span>
                  )}
                </p>
              </div>

              {/* Profile picture for sent messages */}
              {isCurrentUser && (
                <img
                  src={authUser?.profilePic || assets.avatar_icon}
                  alt=""
                  className='w-8 h-8 rounded-full object-cover flex-shrink-0 mt-auto'
                />
              )}
            </div>
          );
        })}

        {/* AI reply streaming in (typing dots until the first words arrive) */}
        {aiPending && isAiChat && (
          <div className='flex gap-2 justify-start' aria-live='polite'>
            <img src={selectedUser?.profilePic || assets.avatar_icon} alt=""
              className='w-8 h-8 rounded-full object-cover flex-shrink-0 mt-auto' />
            <div className='max-w-[85%] sm:max-w-[440px] p-3 rounded-2xl rounded-bl-md text-fluid-sm bg-[#8185B2]/20 text-white'>
              <AiMessage text={aiPending.text} streaming />
            </div>
          </div>
        )}
        <div ref={scrollEnd} className='h-1'></div>
      </div>

      {/* -------------------INPUT AREA-------------------------------------  */}
      <div className='absolute bottom-0 left-0 right-0 flex items-center gap-3 p-3'>
        <div className='flex items-center flex-1 px-3 rounded-full'>
          <input
            type="text"
            placeholder={aiPending && isAiChat ? 'Alison is replying…' : 'Type a message...'}
            disabled={Boolean(aiPending && isAiChat)}
            className='flex-1 text-sm p-3 border-none rounded-lg outline-none text-white placeholder-gray-400'
            onChange={(e) => handleInputChange(e.target.value)}
            value={input}
            onKeyDown={(e) => {
              e.key === "Enter" && handleSendMessage(e);
            }}
          />
          <input type="file" id="image" accept='image/png, image/jpeg, image/webp, image/gif' hidden
            disabled={selectedUser._id === import.meta.env.VITE_AI_ASSISTANT_ID}
            onChange={(e) => handleSendImage(e)}
          />
          <label htmlFor='image' className='p-2 rounded-full cursor-pointer'
            onClick={(e) => {
              if (selectedUser._id === import.meta.env.VITE_AI_ASSISTANT_ID) {
                toast.error("Image upload is disabled for AI Assistant");
                e.preventDefault();
              }
            }
            }>
            <i className={`fi fi-rr-add-image text-lg ${selectedUser._id === import.meta.env.VITE_AI_ASSISTANT_ID ? 'text-gray-500 cursor-not-allowed' : 'text-white cursor-pointer'}`}></i>
          </label>

        </div>
        <i className={`fi fi-ss-paper-plane-top ${aiPending && isAiChat ? 'text-gray-500 cursor-not-allowed' : 'text-white cursor-pointer'}`}
          onClick={(e) => handleSendMessage(e)}
        ></i>

      </div>

    </div>
  ) :
    (
      <div className='h-full flex flex-col justify-center items-center gap-5 text-white text-center px-5'>
        <img src={assets.logo} alt="Chatspace Logo" className='w-66' />
        <h2 className='text-2xl font-semibold'>Select a chat to start messaging</h2>
        <p className='text-gray-400'>Happy chatting!</p>
      </div>
    )
}

export default ChatContainer