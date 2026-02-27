"use client";

import { useState, useEffect, useRef } from "react";
import * as signalR from "@microsoft/signalr";
import Cookies from "js-cookie";
// Thêm vào đầu file
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import VideoCall from './videocall';

// Đăng ký các thành phần biểu đồ
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend
);
interface User {
  id: number;
  username: string;
  avatarUrl?: string;
}
interface Message {
  senderId: number;
  receiverId?: number;
  content: string;
  timestamp?: string;
}
interface Student {
  id: number;
  className: string;
  fullName: string;
  email: string;
  studentCode: string;
  dateOfBirth: string;
}

// Cấu hình API
const API_BASE_URL = "http://localhost:5080/api";

export default function Home() {
  const videoCallRef = useRef<any>(null);

  const handleCallStudent = (id: string) => {
    if (videoCallRef.current) {
      const roomId = `room_${id}`;
      videoCallRef.current.startCall(roomId, "my_id_123", "Giảng viên");
    } else {
      console.error("VideoCall Component chưa sẵn sàng!");
    }
  };
  // --- STATE CHUNG ---
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [myId, setMyId] = useState<number>(); // ID của chính mình
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authRole, setAuthRole] = useState("");
  const [activeTab, setActiveTab] = useState("");
  const [onlineUsers, setOnlineUsers] = useState<any[]>([]);
  const [chartData, setChartData] = useState<any>(null);

  // --- STATE CÁC TAB CŨ ---
  const [students, setStudents] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [roleTargetUser, setRoleTargetUser] = useState("");
  const [roleSelected, setRoleSelected] = useState("Student");

  // Modal & Form Student
  const [showModal, setShowModal] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState({
    fullName: "", className: "", email: "", studentCode: "", dateOfBirth: ""
  });
  const [errors, setErrors] = useState<any>({});

  // --- STATE CHAT (GLOBAL & PRIVATE) ---
  const [chatMessages, setChatMessages] = useState<any[]>([]); // Chat chung
  const [chatInput, setChatInput] = useState(""); // Input chat chung

  // State cho Private Chat
  const [usersList, setUsersList] = useState<User[]>([]); // Danh bạ
  const [selectedUser, setSelectedUser] = useState<User | null>(null); // Người đang chat cùng
  const [privateMessages, setPrivateMessages] = useState<Message[]>([]); // Lịch sử chat riêng
  const [privateInput, setPrivateInput] = useState(""); // Input chat riêng

  const connectionRef = useRef<signalR.HubConnection | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const privateChatRef = useRef<HTMLDivElement>(null);

  // --- EFFECT: KHỞI TẠO & DECODE TOKEN ---
  useEffect(() => {
    const storedToken = Cookies.get("jwtToken");
    if (storedToken) {
      setToken(storedToken);
      const storedUser = Cookies.get("username"); 
      if (storedUser) setUsername(storedUser);
      decodeTokenAndSetId(storedToken);
    }
    setIsLoading(false);
  }, []);

  const decodeTokenAndSetId = (tokenStr: string) => {
    try {
      const base64Url = tokenStr.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(window.atob(base64).split('').map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      const payload = JSON.parse(jsonPayload);
      // Tùy backend trả về claim nào: 'sub', 'nameid', hoặc 'id'
      const id = payload.sub || payload.nameid || payload.id || payload["http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier"];
      setMyId(id);
    } catch (e) { console.error("Lỗi decode token", e); }
  };

  // --- EFFECT: XỬ LÝ KHI CHUYỂN TAB ---
  useEffect(() => {
    if (!token) {
      return;
    }

    if (activeTab === "students") loadStudents();

    if (activeTab === "logs") loadLogs();

    if (activeTab === "chat") {
      loadGlobalChatHistory();
    }
    if (activeTab === "private_chat") {
      loadUsersList()
    };
  }, [activeTab, token]);

  useEffect(() => {
    if (!token) {
      if (connectionRef.current) {
        connectionRef.current.stop();
        connectionRef.current = null;
      }
      return;
    }

    const startConnection = async () => {
      if (connectionRef.current) {
        await connectionRef.current.stop();
      }

      const newConnection = new signalR.HubConnectionBuilder()
        .withUrl("http://localhost:5080/chatHub", {
          accessTokenFactory: () => token // Luôn lấy token mới nhất
        })
        .withAutomaticReconnect()
        .build();

      // --- ĐĂNG KÝ SỰ KIỆN ---
      // A. Dashboard
      newConnection.on("UpdateDashboard", (users) => {
        setOnlineUsers(users);
        processChartData(users);
      });

      newConnection.on("ReceiveMessage", (senderId, senderName, content, timestamp) => {
        setChatMessages(prev => [...prev, {
          senderId, content, timestamp, user: { username: senderName, id: senderId }
        }]);
        scrollToBottom(chatContainerRef);
      });
      newConnection.on("ReceivePrivateMessage", (senderId, message, timestamp) => {
        setPrivateMessages(prev => [...prev, { senderId, content: message, timestamp }]);
        scrollToBottom(privateChatRef);
      });


      try {
        await newConnection.start();
        console.log("SignalR Connected!");


        await newConnection.invoke("JoinGlobalChat");

      } catch (err) {
        console.error("Lỗi kết nối SignalR:", err);
      }

      connectionRef.current = newConnection;
    };

    startConnection();

    // 3. CLEANUP FUNCTION (Cực quan trọng - Chạy khi component bị hủy hoặc Token đổi)
    return () => {
      if (connectionRef.current) {
        // Gỡ bỏ sự kiện để tránh lặp tin nhắn
        connectionRef.current.off("UpdateDashboard");
        connectionRef.current.off("ReceiveMessage");
        connectionRef.current.off("ReceivePrivateMessage");

        // Ngắt kết nối
        connectionRef.current.stop();
        connectionRef.current = null;
      }
    };

  }, [token]); // <--- CHỈ CHẠY LẠI KHI TOKEN THAY ĐỔI
  useEffect(() => {
    if (activeTab === "private_chat" && selectedUser) {
      setPrivateMessages([]);
      loadPrivateChatHistory(selectedUser.id);
    }
  }, [selectedUser, activeTab]);
  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const endpoint = isLoginMode ? "/Auth/login" : "/Auth/register";
    const payload: any = { username: authUsername, password: authPassword };
    if (!isLoginMode) {
      if (!authRole) return alert("Vui lòng chọn quyền!");
      payload.role = authRole;
    }

    try {
      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Lỗi xác thực");

      if (isLoginMode) {
        const receivedToken = data.token || data.Token;
        Cookies.set("jwtToken", receivedToken);
        Cookies.set("username", authUsername);
        setToken(receivedToken);
        setUsername(authUsername);
        decodeTokenAndSetId(receivedToken);
        alert("Đăng nhập thành công!");
      } else {
        alert("Đăng ký thành công! Vui lòng đăng nhập.");
        setIsLoginMode(true);
      }
    } catch (err: any) { alert(err.message); }
  };
  // Thêm hàm này bên trong function Home()
  const handleUploadAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;

    const file = e.target.files[0];

    // Validation phía Client (như yêu cầu của bạn)
    const allowedTypes = ["image/jpeg", "image/png"];
    if (!allowedTypes.includes(file.type)) {
      alert("Chỉ cho phép định dạng .jpg hoặc .png");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`${API_BASE_URL}/Auth/${myId}/upload-avatar`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`
          // Lưu ý: Không để Content-Type là application/json khi gửi FormData
        },
        body: formData,
      });

      if (res.ok) {
        const data = await res.json();
        alert("Cập nhật ảnh đại diện thành công!");
        // Bạn có thể reload hoặc cập nhật lại state user tại đây để hiển thị ảnh mới
        window.location.reload();
      } else {
        alert("Upload thất bại!");
      }
    } catch (err) {
      console.error("Error uploading avatar:", err);
    }
  };
  const logout = async () => {
    try {
      await fetch(`${API_BASE_URL}/Auth/logout`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
    } catch (e) { }
    Cookies.remove("jwtToken");
    Cookies.remove("username");
    setToken(null);
    setPrivateMessages([]);
    setUsername("");
    setActiveTab("");
    if (connectionRef.current) connectionRef.current.stop();
  };


  const scrollToBottom = (ref: React.RefObject<HTMLDivElement | null>) => {
    setTimeout(() => {
      if (ref.current) {
        ref.current.scrollTop = ref.current.scrollHeight;
      }
    }, 100);
  };

  // --- LOGIC CHAT CHUNG ---
  const loadGlobalChatHistory = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/Chat/history/General`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        console.log(data);
        setChatMessages(data);
      }
    } catch (e) { }
  };

  const sendGlobalMessage = async () => {
    if (!connectionRef.current || connectionRef.current.state !== signalR.HubConnectionState.Connected) {
      alert("Mất kết nối với máy chủ. Đang thử kết nối lại...");

      // Thử kết nối lại nếu nó đang tắt
      if (connectionRef.current && connectionRef.current.state === signalR.HubConnectionState.Disconnected) {
        try {
          await connectionRef.current.start();
          console.log("Đã kết nối lại!");
        } catch (err) {
          console.error("Không thể kết nối lại:", err);
          return; // Dừng lại nếu không cứu được
        }
      } else {
        return; // Nếu đang Connecting hoặc Reconnecting thì chờ thôi
      }
    }

    if (!chatInput.trim())
      return;
    try {
      await connectionRef.current.invoke("SendMessageToRoom", 0, chatInput);
      setChatInput(""); // Xóa ô nhập sau khi gửi thành công
    } catch (e) {
      console.error("Gửi tin nhắn thất bại:", e);
      alert("Gửi tin nhắn thất bại. Vui lòng thử lại.");
    }
  };

  // --- LOGIC PRIVATE CHAT ---
  const loadUsersList = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/Chat/user`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        console.log(data)
        setUsersList(data);
      }
    } catch (e) { console.error("Lỗi tải users", e); }
  };

  const selectUserToChat = async (user: User) => {
    setSelectedUser(user);
    // Tải lịch sử chat với người này
    try {
      const res = await fetch(`${API_BASE_URL}/Chat/history/${user.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setPrivateMessages(data);
        console.log(data);
        scrollToBottom(privateChatRef);
      }
    } catch (e) { console.error(e); }
  };

  const sendPrivateMessage = async () => {
    if (!connectionRef.current || connectionRef.current.state !== signalR.HubConnectionState.Connected) {
      alert("Mất kết nối với máy chủ. Đang thử kết nối lại...");

      if (connectionRef.current && connectionRef.current.state === signalR.HubConnectionState.Disconnected) {
        try {
          await connectionRef.current.start();
          console.log("Đã kết nối lại!");
        } catch (err) {
          console.error("Không thể kết nối lại:", err);
          return;
        }
      } else {
        return; // Nếu đang Connecting hoặc Reconnecting thì chờ thôi
      }
    }

    if (!selectedUser || !privateInput.trim())
      return;
    try {
      await connectionRef.current.invoke("SendPrivateMessage", selectedUser.id, privateInput);
      setPrivateInput(""); 
    } catch (e) {
      console.error("Gửi tin nhắn thất bại:", e);
      alert("Gửi tin nhắn thất bại. Vui lòng thử lại.");
    }
  };
  const loadPrivateChatHistory = async (targetId: number) => {
    try {
      // Gọi vào endpoint ta vừa sửa ở Bước 1
      const res = await fetch(`${API_BASE_URL}/Chat/history/${targetId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (res.ok) {
        const data = await res.json();
        setPrivateMessages(data); // Cập nhật state tin nhắn hiển thị

        // Tự động cuộn xuống cuối (UX tốt hơn)
        setTimeout(() => {
          if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
          }
        }, 100);
      }
    } catch (e) {
      console.error("Lỗi tải lịch sử chat:", e);
    }
  };
  // --- LOGIC SINH VIÊN & LOGS (GIỮ NGUYÊN) ---
  const loadStudents = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/Student`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 401 || res.status === 403) return alert("Không có quyền!");
      const data = await res.json();
      setStudents(Array.isArray(data) ? data : data.items || []);
    } catch (e) { }
  };

  const loadLogs = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/UserLog`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) setLogs(await res.json());
      else if (res.status === 403) alert("Bạn không phải Admin");
    } catch (e) { }
  }
  const processChartData = (users: any[]) => {
    const adminCount = users.filter(u => u.role === 'Admin').length;
    const teacherCount = users.filter(u => u.role === 'Teacher').length;
    const studentCount = users.filter(u => u.role === 'Student').length;

    setChartData({
      labels: ['Admin', 'Giáo viên', 'Sinh viên'],
      datasets: [
        {
          label: 'Số lượng đang Online',
          data: [adminCount, teacherCount, studentCount],
          backgroundColor: [
            'rgba(255, 99, 132, 0.5)', // Màu đỏ cho Admin
            'rgba(54, 162, 235, 0.5)', // Màu xanh cho GV
            'rgba(75, 192, 192, 0.5)', // Màu xanh lá cho SV
          ],
          borderColor: [
            'rgba(255, 99, 132, 1)',
            'rgba(54, 162, 235, 1)',
            'rgba(75, 192, 192, 1)',
          ],
          borderWidth: 1,
        },
      ],
    });
  };
  const handleSaveStudent = async () => {
    let newErrors: any = {};

    const nameValidate = formData.fullName.trim();
    const classNameValidate = formData.className.trim();
    const emailValidate = formData.email.trim();
    const dob = formData.dateOfBirth;

    if (!nameValidate) {
      newErrors.fullName = "Tên không được trống";
    } else if (nameValidate.length < 5 || nameValidate.length > 50) {
      newErrors.fullName = "Tên phải có độ dài từ 5-50 ký tự";
    }

    if (!classNameValidate) {
      newErrors.className = "Lớp không được để trống";
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailValidate) {
      newErrors.email = "Email không được để trống";
    } else if (!emailRegex.test(emailValidate)) {
      newErrors.email = "Email không đúng định dạng (ví dụ: abc@gmail.com)";
    }

    if (!dob) {
      newErrors.dateOfBirth = "Ngày sinh không được để trống";
    } else {
      const birthDate = new Date(dob);
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      if (birthDate >= today) {
        newErrors.dateOfBirth = "Ngày sinh phải nhỏ hơn ngày hiện tại";
      }
    }

    if (!formData.studentCode.trim()) {
      newErrors.studentCode = "Mã SV không được để trống";
    }

    // --- KIỂM TRA LỖI ---
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return; // Dừng lại nếu có lỗi
    }

    // --- GỌI API (Logic cũ) ---
    const url = isEditMode ? `${API_BASE_URL}/Student/${editingId}` : `${API_BASE_URL}/Student`;
    const method = isEditMode ? "PUT" : "POST";
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(formData)
      });
      if (!res.ok) {
        const err = await res.json();
        return alert(err.message || "Có lỗi xảy ra");
      }

      setShowModal(false);
      loadStudents();
      alert("Thành công!");
    } catch (e: any) {
      alert(e.message)
    }
  };

  const handleDeleteStudent = async (id: number) => {
    if (!confirm("Xóa?")) return;
    await fetch(`${API_BASE_URL}/Student/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    loadStudents();
  }

  const changeRole = async () => {
    if (!roleTargetUser) return alert("Nhập username");
    try {
      const res = await fetch(`${API_BASE_URL}/Auth/change-role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ username: roleTargetUser, newRole: roleSelected })
      });
      const data = await res.json(); alert(data.message || data.Message);
    } catch (e) { }
  }
  // <VideoCall ref={videoCallRef} />
  // --- GIAO DIỆN (RENDER) ---
  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        Đang tải dữ liệu...
      </div>
    );
  }
  if (!token) {
    return (
      <div className="auth-container" style={{ display: 'flex', justifyContent: 'center', marginTop: 50 }}>
        <div className="form-wrapper" style={{ padding: 20, border: '1px solid #ccc', borderRadius: 8 }}>
          <h2 style={{ marginBottom: 20, color: "#333" }}>{isLoginMode ? "Đăng Nhập" : "Đăng Ký"}</h2>
          <form onSubmit={handleAuth} style={{ display: 'flex', flexDirection: 'column', gap: 10, width: 300 }}>
            <input type="text" placeholder="Username" value={authUsername} onChange={(e) => setAuthUsername(e.target.value)} required style={{ padding: 8 }} />
            <input type="password" placeholder="Password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} required style={{ padding: 8 }} />
            {!isLoginMode && (
              <select value={authRole} onChange={(e) => setAuthRole(e.target.value)} required style={{ padding: 8 }}>
                <option value="" disabled>-- Chọn quyền --</option>
                <option value="Admin">Admin</option>
                <option value="Teacher">Giáo viên</option>
                <option value="Student">Sinh viên</option>
              </select>
            )}
            <button type="submit" style={{ padding: 10, background: '#007bff', color: '#fff', border: 'none', borderRadius: 4 }}>{isLoginMode ? "LOGIN" : "REGISTER"}</button>
          </form>
          <p onClick={() => setIsLoginMode(!isLoginMode)} style={{ marginTop: 15, cursor: 'pointer', color: 'blue' }}>
            {isLoginMode ? "Chưa có tài khoản? Đăng ký" : "Đã có tài khoản? Đăng nhập"}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="dashboard-container">
      <header>
        <h1><i className="fas fa-user-graduate"></i>Quản Lý Sinh Viên</h1>
        <div className="user-info">
          <div className="avatar-wrapper" style={{ position: 'relative', cursor: 'pointer' }}>
            <label htmlFor="avatar-input">
              <img
                src={onlineUsers.find(u => u.id == myId)?.avatarUrl
                  ? `http://localhost:5080${onlineUsers.find(u => u.id == myId).avatarUrl}`
                  : "http://via.placeholder.com/40"}
                alt="Avatar"
                style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', border: '2px solid #007bff' }}
              />
              <div style={{ position: 'absolute', bottom: 0, right: 0, background: '#fff', borderRadius: '50%', width: 14, height: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #ddd' }}>
                <i className="fas fa-camera" style={{ fontSize: '8px', color: '#666' }}></i>
              </div>
            </label>
            <input
              id="avatar-input"
              type="file"
              accept=".jpg,.jpeg,.png"
              style={{ display: 'none' }}
              onChange={handleUploadAvatar}
            />
          </div>
          {/* ----------------------------------------------- */}
          <span style={{ marginRight: 10 }}>Hi, {username}</span>
          <button onClick={logout} className="btn-logout">
            <i className="fas fa-sign-out-alt"></i> Đăng xuất
          </button>
        </div>
      </header>

      {/* NAVIGATION TABS */}
      <nav className="tabs">
        <button className={`tab-btn ${activeTab === 'students' ? 'active' : ''}`} onClick={() => setActiveTab('students')}>
          Danh sách Sinh viên
        </button>
        <button className={`tab-btn ${activeTab === 'roles' ? 'active' : ''}`} onClick={() => setActiveTab('roles')}>
          Phân Quyền (Admin)
        </button>
        <button className={`tab-btn ${activeTab === 'logs' ? 'active' : ''}`} onClick={() => setActiveTab('logs')}>
          Nhật Ký Hệ Thống
        </button>
        <button className={`tab-btn ${activeTab === 'chat' ? 'active' : ''}`} onClick={() => setActiveTab('chat')}>
          Phòng Chat Hệ Thống
        </button>
        <button className={`tab-btn ${activeTab === 'private_chat' ? 'active' : ''}`} onClick={() => setActiveTab('private_chat')}>
          Nhắn tin
        </button>
        <button className={`tab-btn ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveTab('dashboard')}>
          Biểu đồ
        </button>
      </nav>

      {/* 1. STUDENTS */}
      {activeTab === 'students' && (
        <div className="tab-content active">
          <div className="toolbar">
            <button className="btn-add" onClick={() => {
              setFormData({ fullName: "", className: "", email: "", studentCode: "", dateOfBirth: "" });
              setIsEditMode(false);
              setShowModal(true);
            }}>
              <i className="fas fa-plus"></i> Thêm Mới
            </button>
            <button className="btn-excel" onClick={() => window.open(`${API_BASE_URL}/Student/export-excel`)}>
              <i className="fas fa-file-excel"></i> Xuất Excel
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Họ Tên</th>
                <th>Lớp</th>
                <th>Email</th>
                <th>Mã SV</th>
                <th>Ngày sinh</th>
                <th>Hành động</th>
              </tr>
            </thead>
            <tbody>
              {students.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center' }}>Không có dữ liệu</td></tr>
              ) : (
                students.map(st => (
                  <tr key={st.id}>
                    <td>{st.fullName}</td>
                    <td>{st.className}</td>
                    <td>{st.email}</td>
                    <td>{st.studentCode}</td>
                    <td>{new Date(st.dateOfBirth).toLocaleDateString('vi-VN')}</td>
                    <td>
                      <button className="btn-edit" onClick={() => {
                        setIsEditMode(true);

                        const formattedDate = st.dateOfBirth
                          ? new Date(st.dateOfBirth).toISOString().split('T')[0]
                          : "";

                        setFormData({
                          fullName: st.fullName,
                          className: st.className,
                          email: st.email,
                          studentCode: st.studentCode,
                          dateOfBirth: formattedDate
                        });
                        setShowModal(true);
                        setEditingId(st.id);
                      }}><i className="fas fa-edit"></i></button>
                      <button className="btn-delete" onClick={() => handleDeleteStudent(st.id)}><i className="fas fa-trash"></i></button>
                      <button
                        onClick={() => handleCallStudent(st.id.toString())}
                        className="btn-call"
                      >
                        <i className="fas fa-phone-alt"></i>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 2. ROLES */}
      {activeTab === 'roles' && (
        <div className="tab-content active">
          <div className="role-panel">
            <h3 style={{ textAlign: 'center', marginBottom: 20 }}>Thay đổi quyền</h3>
            <div className="form-group">
              <label>Username:</label>
              <input type="text" value={roleTargetUser} onChange={e => setRoleTargetUser(e.target.value)} />
            </div>
            <div className="form-group">
              <label>Role mới:</label>
              <select value={roleSelected} onChange={e => setRoleSelected(e.target.value)}>
                <option value="Admin">Admin</option>
                <option value="Teacher">Teacher</option>
                <option value="Student">Student</option>
              </select>
            </div>
            <button className="btn-save" style={{ width: '100%' }} onClick={changeRole}>Cập nhật</button>
          </div>
        </div>
      )}
      {/* 3. LOGS */}
      {activeTab === 'logs' && (
        <div className="tab-content active">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <h3>Nhật ký hoạt động</h3>
            <button onClick={loadLogs}><i className="fas fa-sync"></i> Làm mới</button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Tài khoản</th>
                <th>Đăng nhập</th>
                <th>Đăng xuất</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log, idx) => (
                <tr key={idx}>
                  <td><b>{log.userName}</b></td>
                  <td>{new Date(log.logIn).toLocaleString('vi-VN')}</td>
                  <td>{log.logOut ? new Date(log.logOut).toLocaleString('vi-VN') : '--'}</td>
                  <td>{log.logOut ? 'Đã thoát' : <span style={{ color: 'green' }}>Online</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {/* 4. CHAT CHUNG (GLOBAL) */}
      {activeTab === 'chat' && (
        <div className="tab-content active">
          <div className="chat-wrapper" style={{ maxWidth: 800, margin: '0 auto', border: '1px solid #ddd', borderRadius: 8, height: 500, display: 'flex', flexDirection: 'column', background: '#fff' }}>
            <div id="chat-messages" ref={chatContainerRef} style={{ flex: 1, overflowY: 'auto', padding: 20, background: '#f9f9f9' }}>
              <div style={{ textAlign: 'center', color: '#999', fontStyle: 'italic' }}>Chào mừng đến phòng chat chung!</div>
              {chatMessages.map((msg, idx) => {
                const isMe = msg.senderId == myId;
                return (
                  <div key={idx} className={`message-item ${isMe ? 'message-sent' : 'message-received'}`}>
                    <span className="message-info" style={{ color: isMe ? '#e0e0e0' : '#2c3e50' }}>
                      {msg.user.username} • {new Date(msg.timestamp || msg.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <div>{msg.content}</div>
                  </div>
                )
              })}
            </div>

            <div style={{ padding: 15, display: 'flex', gap: 10, background: '#fff', borderTop: '1px solid #eee' }}>
              <input
                type="text"
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendGlobalMessage()}
                placeholder="Nhập tin nhắn..."
                style={{ flex: 1, padding: 10, borderRadius: 4, border: '1px solid #ddd' }}
              />
              <button className="btn-add"
                onClick={sendGlobalMessage}
                style={{ margin: 0 }}><i className="fas fa-paper-plane"></i> Gửi</button>
            </div>
          </div>
        </div>
      )}
      {/* 5. NHẮN TIN RIÊNG (PRIVATE CHAT) - CÓ DANH SÁCH BÊN TRÁI */}
      {activeTab === 'private_chat' && (
        <div className="tab-content active">
          <div className="chat-wrapper" style={{ maxWidth: 900, margin: '0 auto', border: '1px solid #ddd', borderRadius: 8, height: 500, display: 'flex', background: '#fff', overflow: 'hidden' }}>

            {/* CỘT TRÁI: DANH SÁCH USER (30%) */}
            <div style={{ width: '30%', borderRight: '1px solid #ddd', background: '#f8f9fa', display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: 15, borderBottom: '1px solid #ddd', fontWeight: 'bold', background: '#e9ecef', color: '#495057' }}>
                <i className="fas fa-address-book"></i> Danh bạ
              </div>
              <div style={{ flex: 1, overflowY: 'auto' }}>
                {usersList.map(u => (
                  <div
                    key={u.id}
                    onClick={() => selectUserToChat(u)}
                    style={{
                      padding: '15px',
                      cursor: 'pointer',
                      borderBottom: '1px solid #f1f1f1',
                      background: selectedUser?.id === u.id ? '#e3f2fd' : 'transparent', 
                      color: selectedUser?.id === u.id ? '#0d6efd' : '#333',
                      fontWeight: selectedUser?.id === u.id ? 'bold' : 'normal',
                      transition: 'all 0.2s'
                    }}
                    className="user-item-hover" 
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {/* Hiển thị Avatar của từng User trong danh bạ */}
                      <img
                        src={u.avatarUrl
                          ? `http://localhost:5080${u.avatarUrl}`
                          : "http://via.placeholder.com/32"}
                        alt={u.username}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: '1px solid #ddd'
                        }}
                      />
                      <span>{u.username}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* CỘT PHẢI: KHUNG CHAT (70%) */}
            <div style={{ width: '70%', display: 'flex', flexDirection: 'column', background: '#fff' }}>
              {selectedUser ? (
                <>
                  {/* Header tên người đang chat */}
                  <div style={{ padding: '10px 15px', borderBottom: '1px solid #eee', background: '#fff', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 2px 4px rgba(0,0,0,0.05)', zIndex: 1 }}>
                    <span style={{ width: 8, height: 8, background: '#28a745', borderRadius: '50%', display: 'inline-block' }}></span>
                    Chat với: <span style={{ color: '#007bff' }}>{selectedUser.username}</span>
                  </div>

                  {/* Vùng hiển thị tin nhắn */}
                  <div ref={privateChatRef} style={{ flex: 1, overflowY: 'auto', padding: 20, background: '#f4f6f8' }}>
                    {privateMessages
                      .filter(m =>
                        (m.senderId == selectedUser.id) ||
                        (m.senderId == myId && m.receiverId == selectedUser.id) ||
                        (m.senderId == myId && !m.receiverId)
                      )
                      .map((msg, idx) => {
                        const isMe = msg.senderId == myId;
                        return (
                          <div key={idx} className={`message-item ${isMe ? 'message-sent' : 'message-received'}`}>
                            <span className="message-info" style={{ color: isMe ? '#e0e0e0' : '#2c3e50', fontSize: '0.8rem', marginBottom: 4, display: 'block' }}>
                              {isMe ? 'Tôi' : selectedUser.username} • {new Date(msg.timestamp || Date.now()).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            <div className="message-content">
                              {msg.content}
                            </div>
                          </div>
                        )
                      })}
                  </div>


                  <div style={{ padding: 15, display: 'flex', gap: 10, background: '#fff', borderTop: '1px solid #eee' }}>
                    <input
                      type="text"
                      value={privateInput}
                      onChange={e => setPrivateInput(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && sendPrivateMessage()}
                      placeholder={`Nhắn cho ${selectedUser.username}...`}
                      style={{ flex: 1, padding: 10, borderRadius: 20, border: '1px solid #ccc', outline: 'none', paddingLeft: 15 }}
                    />
                    <button
                      className="btn-add"
                      onClick={sendPrivateMessage}
                      style={{ margin: 0, borderRadius: 20, padding: '0 20px' }}
                    >
                      <i className="fas fa-paper-plane"></i>
                    </button>
                  </div>
                </>
              ) : (
                // Màn hình chờ khi chưa chọn ai
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#999', background: '#f8f9fa' }}>
                  <div style={{ fontSize: 50, marginBottom: 20, opacity: 0.2 }}><i className="fas fa-comments"></i></div>
                  <p>Chọn một người dùng từ danh sách bên trái</p>
                  <p>để bắt đầu trò chuyện riêng tư.</p>
                </div>
              )}
            </div>

          </div>
        </div>
      )}
      {/* 6. NỘI DUNG DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="tab-content active" style={{ display: 'flex', gap: 20 }}>

          <div style={{ flex: 1, background: '#fff', padding: 20, borderRadius: 8, border: '1px solid #ddd' }}>
            <h3><i className="fas fa-users" style={{ color: 'green' }}></i> Đang Online ({onlineUsers.length})</h3>
            <ul style={{ listStyle: 'none', padding: 0, marginTop: 15 }}>
              {onlineUsers.map((u, idx) => (
                <li key={idx} style={{ padding: '10px 0', borderBottom: '1px solid #eee', display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    <span style={{ width: 10, height: 10, background: '#28a745', borderRadius: '50%', display: 'inline-block', marginRight: 8 }}></span>
                    <b>{u.username}</b>
                  </span>
                  <span className="badge" style={{ background: '#eee', padding: '2px 8px', borderRadius: 4, fontSize: 12 }}>{u.role}</span>
                </li>
              ))}
            </ul>
          </div>
          <div style={{ flex: 2, background: '#fff', padding: 20, borderRadius: 8, border: '1px solid #ddd' }}>
            <h3>Thống kê Real-time</h3>
            <div style={{ height: 300 }}>
              {chartData ? (
                <Bar
                  data={chartData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                      y: {
                        beginAtZero: true,
                        ticks: { stepSize: 1 } // Chỉ hiện số nguyên
                      }
                    }
                  }}
                />
              ) : <p>Đang tải dữ liệu...</p>}
            </div>
          </div>
        </div>
      )}
      {/* MODAL (Giữ nguyên) */}
      {showModal && (
        <div className="modal" style={{ display: 'flex' }}>
          <div className="modal-content">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15 }}>
              <h3>{isEditMode ? "Cập Nhật" : "Thêm Mới"}</h3>
              <span onClick={() => {
                setShowModal(false)
                setErrors({})
              }} style={{ cursor: 'pointer', fontSize: 24 }}>&times;</span>
            </div>
            <div style={{ marginBottom: 10 }}>
              <input type="text" placeholder="Họ tên" value={formData.fullName} onChange={e => setFormData({ ...formData, fullName: e.target.value })} />
              <small className="text-danger">{errors.fullName}</small>
            </div>
            <div style={{ marginBottom: 10 }}>
              <input type="text" placeholder="Lớp" value={formData.className} onChange={e => setFormData({ ...formData, className: e.target.value })} />
              <small className="text-danger">{errors.className}</small>
            </div>
            <div style={{ marginBottom: 10 }}>
              <input type="email" placeholder="Email" value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value })} />
              <small className="text-danger">{errors.email}</small>
            </div>
            <div style={{ marginBottom: 10 }}>
              <input type="text" placeholder="Mã SV" disabled={isEditMode} value={formData.studentCode}
                style={{ backgroundColor: isEditMode ? '#e9ecef' : 'white', cursor: isEditMode ? 'not-allowed' : 'text' }}
                onChange={e => setFormData({ ...formData, studentCode: e.target.value })} />
              <small className="text-danger">{errors.studentCode}</small>
            </div>
            <div style={{ marginBottom: 10 }}>
              <input type="date" value={formData.dateOfBirth} onChange={e => setFormData({ ...formData, dateOfBirth: e.target.value })} />
              <small className="text-danger">{errors.dateOfBirth}</small>
            </div>
            <div className="modal-actions">
              <button className="btn-save" onClick={() => handleSaveStudent()}>Lưu lại</button>
              <button className="btn-cancel" onClick={() => {
                setShowModal(false)
                setErrors({})
              }}>Hủy</button>
            </div>
          </div>
        </div>
      )}
      <VideoCall ref={videoCallRef} />
    </div>
  );

}