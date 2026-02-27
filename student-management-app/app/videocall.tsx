'use client';

import { useState, useImperativeHandle, forwardRef, useRef, useEffect } from 'react';

const VideoCall = forwardRef((props, ref) => {
  const [isOpen, setIsOpen] = useState(false);
  const [callConfig, setCallConfig] = useState<{ roomId: string, userId: string, userName: string } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const zpRef = useRef<any>(null);

  useImperativeHandle(ref, () => ({
    startCall: (roomId: string, userId: string, userName: string) => {
      setCallConfig({ roomId, userId, userName });
      setIsOpen(true);
    }
  }));

  useEffect(() => {
    let active = true;

    if (isOpen && callConfig) {
      const initZego = async () => {
        await new Promise(resolve => setTimeout(resolve, 300));

        if (!containerRef.current || !active) return;

        try {
          const response = await fetch(
            `https://localhost:7152/api/call/token?userId=${callConfig.userId}&roomId=${callConfig.roomId}`
          );
          const data = await response.json();

          if (data.token && active) {
            const { ZegoUIKitPrebuilt } = await import('@zegocloud/zego-uikit-prebuilt');
            
            if (zpRef.current) {
                zpRef.current.destroy();
            }

            const zp = ZegoUIKitPrebuilt.create(data.token);
            console.log(zp);
            console.log("scrt");
            const forceZp = 0;
            zpRef.current = zp;

            zp.joinRoom({
              container: containerRef.current,
              scenario: { mode: ZegoUIKitPrebuilt.OneONoneCall },
              showScreenSharingButton: true,
              onLeaveRoom: () => handleEndCall(),
            });
          }
        } catch (error) {
          console.error("Lỗi khởi tạo:", error);
        }
      };

      initZego();
    }

    return () => { active = false; };
  }, [isOpen, callConfig]);

  const handleEndCall = () => {
    if (zpRef.current) {
      zpRef.current.destroy();
      zpRef.current = null;
    }
    setIsOpen(false);
    setCallConfig(null);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] bg-black bg-opacity-90 flex items-center justify-center">
      <div 
        ref={containerRef} 
        id="zego-container"
        className="w-full h-full"
        style={{ width: '100vw', height: '100vh', position: 'relative' }} 
      />
      <button 
        onClick={handleEndCall}
        className="absolute top-5 right-5 bg-red-600 hover:bg-red-700 text-white px-5 py-2 rounded-md font-bold z-[10001]"
      >
        THOÁT
      </button>
    </div>
  );
});

VideoCall.displayName = 'VideoCall';
export default VideoCall;