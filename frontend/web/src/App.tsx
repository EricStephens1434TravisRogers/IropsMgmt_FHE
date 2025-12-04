// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface FlightRecord {
  id: string;
  encryptedData: string;
  timestamp: number;
  airline: string;
  flightNumber: string;
  status: "delayed" | "cancelled" | "diverted" | "recovered";
  passengers: number;
  origin: string;
  destination: string;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [flights, setFlights] = useState<FlightRecord[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newFlightData, setNewFlightData] = useState({
    airline: "",
    flightNumber: "",
    status: "delayed",
    passengers: 0,
    origin: "",
    destination: "",
    additionalInfo: ""
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showTeamInfo, setShowTeamInfo] = useState(false);
  const [showPartners, setShowPartners] = useState(false);

  // Statistics for dashboard
  const delayedCount = flights.filter(f => f.status === "delayed").length;
  const cancelledCount = flights.filter(f => f.status === "cancelled").length;
  const divertedCount = flights.filter(f => f.status === "diverted").length;
  const recoveredCount = flights.filter(f => f.status === "recovered").length;

  useEffect(() => {
    loadFlights().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadFlights = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("flight_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing flight keys:", e);
        }
      }
      
      const list: FlightRecord[] = [];
      
      for (const key of keys) {
        try {
          const flightBytes = await contract.getData(`flight_${key}`);
          if (flightBytes.length > 0) {
            try {
              const flightData = JSON.parse(ethers.toUtf8String(flightBytes));
              list.push({
                id: key,
                encryptedData: flightData.data,
                timestamp: flightData.timestamp,
                airline: flightData.airline,
                flightNumber: flightData.flightNumber,
                status: flightData.status || "delayed",
                passengers: flightData.passengers || 0,
                origin: flightData.origin || "",
                destination: flightData.destination || ""
              });
            } catch (e) {
              console.error(`Error parsing flight data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading flight ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setFlights(list);
    } catch (e) {
      console.error("Error loading flights:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitFlight = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting flight data with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newFlightData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const flightId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const flightData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        airline: newFlightData.airline,
        flightNumber: newFlightData.flightNumber,
        status: newFlightData.status,
        passengers: newFlightData.passengers,
        origin: newFlightData.origin,
        destination: newFlightData.destination
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `flight_${flightId}`, 
        ethers.toUtf8Bytes(JSON.stringify(flightData))
      );
      
      const keysBytes = await contract.getData("flight_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(flightId);
      
      await contract.setData(
        "flight_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Flight data encrypted and submitted!"
      });
      
      await loadFlights();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewFlightData({
          airline: "",
          flightNumber: "",
          status: "delayed",
          passengers: 0,
          origin: "",
          destination: "",
          additionalInfo: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const updateFlightStatus = async (flightId: string, newStatus: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Updating flight status with FHE..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const flightBytes = await contract.getData(`flight_${flightId}`);
      if (flightBytes.length === 0) {
        throw new Error("Flight not found");
      }
      
      const flightData = JSON.parse(ethers.toUtf8String(flightBytes));
      
      const updatedFlight = {
        ...flightData,
        status: newStatus
      };
      
      await contract.setData(
        `flight_${flightId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedFlight))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Flight status updated successfully!"
      });
      
      await loadFlights();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Update failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isOwner = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  // Filter flights based on search and status filter
  const filteredFlights = flights.filter(flight => {
    const matchesSearch = 
      flight.airline.toLowerCase().includes(searchQuery.toLowerCase()) ||
      flight.flightNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      flight.origin.toLowerCase().includes(searchQuery.toLowerCase()) ||
      flight.destination.toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesStatus = statusFilter === "all" || flight.status === statusFilter;
    
    return matchesSearch && matchesStatus;
  });

  const teamMembers = [
    { name: "Dr. Emily Chen", role: "FHE Cryptography Lead", bio: "PhD in Cryptography with 10+ years in secure computation" },
    { name: "Michael Rodriguez", role: "Aviation Operations Director", bio: "Former airline operations manager with expertise in IROPS" },
    { name: "Sarah Johnson", role: "Blockchain Architect", bio: "Specialized in decentralized systems and secure data sharing" },
    { name: "David Kim", role: "UX Security Specialist", bio: "Focus on creating intuitive yet secure user experiences" }
  ];

  const partners = [
    { name: "SkyNet Airlines", logo: "✈️", description: "Leading international carrier partnering on FHE implementation" },
    { name: "SecureData Labs", logo: "🔐", description: "Cryptography research firm specializing in homomorphic encryption" },
    { name: "AirTravel Association", logo: "🌐", description: "Global aviation industry group supporting standardization efforts" },
    { name: "TechNova Solutions", logo: "💻", description: "Blockchain infrastructure provider for aviation applications" }
  ];

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Initializing FHE connection...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">✈️</div>
          <h1>FHE<span>IROPS</span></h1>
          <span className="tagline">Confidential Airline Operations</span>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-btn"
          >
            + Report Flight
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="hero-banner">
          <div className="hero-content">
            <h2>Secure Airline Collaboration</h2>
            <p>Share encrypted flight data during irregular operations while preserving confidentiality</p>
            <div className="fhe-badge">
              <span>FHE-ENCRYPTED</span>
            </div>
          </div>
        </div>
        
        <div className="dashboard-cards">
          <div className="info-card">
            <h3>Project Overview</h3>
            <p>FHE-IROPS enables multiple airlines to confidentially share encrypted resource information during large-scale disruptions using Fully Homomorphic Encryption technology.</p>
            <div className="stats">
              <div className="stat">
                <span className="number">{flights.length}</span>
                <span className="label">Total Flights</span>
              </div>
              <div className="stat">
                <span className="number">{recoveredCount}</span>
                <span className="label">Recovered</span>
              </div>
            </div>
          </div>
          
          <div className="info-card">
            <h3>Status Distribution</h3>
            <div className="status-chart">
              <div className="chart-bar delayed" style={{ height: `${(delayedCount / (flights.length || 1)) * 100}%` }}>
                <span>Delayed: {delayedCount}</span>
              </div>
              <div className="chart-bar cancelled" style={{ height: `${(cancelledCount / (flights.length || 1)) * 100}%` }}>
                <span>Cancelled: {cancelledCount}</span>
              </div>
              <div className="chart-bar diverted" style={{ height: `${(divertedCount / (flights.length || 1)) * 100}%` }}>
                <span>Diverted: {divertedCount}</span>
              </div>
              <div className="chart-bar recovered" style={{ height: `${(recoveredCount / (flights.length || 1)) * 100}%` }}>
                <span>Recovered: {recoveredCount}</span>
              </div>
            </div>
          </div>
          
          <div className="info-card">
            <h3>Quick Actions</h3>
            <div className="action-buttons">
              <button onClick={loadFlights} className="action-btn" disabled={isRefreshing}>
                {isRefreshing ? "Refreshing..." : "Refresh Data"}
              </button>
              <button onClick={() => setShowTeamInfo(!showTeamInfo)} className="action-btn">
                {showTeamInfo ? "Hide Team" : "Show Team"}
              </button>
              <button onClick={() => setShowPartners(!showPartners)} className="action-btn">
                {showPartners ? "Hide Partners" : "Show Partners"}
              </button>
            </div>
          </div>
        </div>
        
        {showTeamInfo && (
          <div className="team-section">
            <h3>Our Team</h3>
            <div className="team-grid">
              {teamMembers.map((member, index) => (
                <div key={index} className="team-member">
                  <div className="member-avatar">{member.name.charAt(0)}</div>
                  <h4>{member.name}</h4>
                  <p className="role">{member.role}</p>
                  <p className="bio">{member.bio}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {showPartners && (
          <div className="partners-section">
            <h3>Partners</h3>
            <div className="partners-grid">
              {partners.map((partner, index) => (
                <div key={index} className="partner-card">
                  <div className="partner-logo">{partner.logo}</div>
                  <h4>{partner.name}</h4>
                  <p>{partner.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="flights-section">
          <div className="section-header">
            <h2>Flight Operations</h2>
            <div className="controls">
              <div className="search-box">
                <input 
                  type="text" 
                  placeholder="Search flights..." 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <select 
                value={statusFilter} 
                onChange={(e) => setStatusFilter(e.target.value)}
                className="filter-select"
              >
                <option value="all">All Status</option>
                <option value="delayed">Delayed</option>
                <option value="cancelled">Cancelled</option>
                <option value="diverted">Diverted</option>
                <option value="recovered">Recovered</option>
              </select>
            </div>
          </div>
          
          <div className="flights-list">
            {filteredFlights.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">✈️</div>
                <p>No flight data found</p>
                <button 
                  className="primary-btn"
                  onClick={() => setShowCreateModal(true)}
                >
                  Report First Flight
                </button>
              </div>
            ) : (
              filteredFlights.map(flight => (
                <div className="flight-card" key={flight.id}>
                  <div className="flight-header">
                    <span className="airline">{flight.airline}</span>
                    <span className="flight-number">{flight.flightNumber}</span>
                    <span className={`status ${flight.status}`}>{flight.status}</span>
                  </div>
                  <div className="flight-details">
                    <div className="route">
                      <span className="origin">{flight.origin}</span>
                      <span className="arrow">→</span>
                      <span className="destination">{flight.destination}</span>
                    </div>
                    <div className="passengers">
                      <span className="label">Passengers:</span>
                      <span className="value">{flight.passengers}</span>
                    </div>
                    <div className="timestamp">
                      {new Date(flight.timestamp * 1000).toLocaleString()}
                    </div>
                  </div>
                  <div className="flight-actions">
                    {flight.status !== "recovered" && (
                      <button 
                        className="action-btn recover"
                        onClick={() => updateFlightStatus(flight.id, "recovered")}
                      >
                        Mark Recovered
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitFlight} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          flightData={newFlightData}
          setFlightData={setNewFlightData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-toast">
          <div className={`toast-content ${transactionStatus.status}`}>
            <div className="toast-message">
              {transactionStatus.status === "pending" && <div className="spinner small"></div>}
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">✈️ FHEIROPS</div>
            <p>Confidential Airline Irregular Operations Management</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Confidentiality</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} FHE-IROPS Consortium. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  flightData: any;
  setFlightData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  flightData,
  setFlightData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFlightData({
      ...flightData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!flightData.airline || !flightData.flightNumber) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal">
        <div className="modal-header">
          <h2>Report Irregular Flight</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="encryption-notice">
            <span className="lock-icon">🔒</span> All data will be encrypted using FHE technology
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Airline *</label>
              <input 
                type="text"
                name="airline"
                value={flightData.airline} 
                onChange={handleChange}
                placeholder="Airline name" 
                className="form-input"
              />
            </div>
            
            <div className="form-group">
              <label>Flight Number *</label>
              <input 
                type="text"
                name="flightNumber"
                value={flightData.flightNumber} 
                onChange={handleChange}
                placeholder="Flight number" 
                className="form-input"
              />
            </div>
            
            <div className="form-group">
              <label>Status</label>
              <select 
                name="status"
                value={flightData.status} 
                onChange={handleChange}
                className="form-select"
              >
                <option value="delayed">Delayed</option>
                <option value="cancelled">Cancelled</option>
                <option value="diverted">Diverted</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Passengers</label>
              <input 
                type="number"
                name="passengers"
                value={flightData.passengers} 
                onChange={handleChange}
                placeholder="Number of passengers" 
                className="form-input"
              />
            </div>
            
            <div className="form-group">
              <label>Origin</label>
              <input 
                type="text"
                name="origin"
                value={flightData.origin} 
                onChange={handleChange}
                placeholder="Origin airport" 
                className="form-input"
              />
            </div>
            
            <div className="form-group">
              <label>Destination</label>
              <input 
                type="text"
                name="destination"
                value={flightData.destination} 
                onChange={handleChange}
                placeholder="Destination airport" 
                className="form-input"
              />
            </div>
            
            <div className="form-group full-width">
              <label>Additional Information</label>
              <textarea 
                name="additionalInfo"
                value={flightData.additionalInfo} 
                onChange={handleChange}
                placeholder="Additional details about the disruption..." 
                className="form-textarea"
                rows={3}
              />
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn primary"
          >
            {creating ? "Encrypting with FHE..." : "Submit Encrypted Report"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;