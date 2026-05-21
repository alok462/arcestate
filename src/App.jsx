import { useState, useEffect } from "react";
import { ethers } from "ethers";

// ─── CONTRACT CONFIG ───────────────────────────────────────
const CONTRACT_ADDRESS = "0x12A6cca83395030971a2452c91192655Ccdc0442";
const USDC_ADDRESS     = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";

const ARC_TESTNET = {
  chainId: "0x4CEF52",  // 5042002 in hex (correct)
  chainName: "Arc Network Testnet",
  rpcUrls: ["https://rpc.testnet.arc.network"],
  nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
  blockExplorerUrls: ["https://testnet.arcscan.app"],
};

const CONTRACT_ABI = [
  "function listProperty(string,string,uint256,uint256) returns (uint256)",
  "function buyShares(uint256,uint256) external",
  "function payRent(uint256,uint256) external",
  "function getProperty(uint256) view returns (tuple(uint256 id,string name,string location,uint256 monthlyRent,uint256 pricePerShare,uint256 availableShares,address landlord,bool active,uint256 totalCollected,uint256 lastPayoutTime))",
  "function getAllPropertyIds() view returns (uint256[])",
  "function getShareHolder(uint256,address) view returns (uint256,uint256)",
  "function getShareholderList(uint256) view returns (address[])",
  "function previewDistribution(uint256,uint256) view returns (address[],uint256[])",
  "function propertyCount() view returns (uint256)",
];

const USDC_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
];

// ─── MOCK PROPERTIES (shown when no on-chain properties yet) ───
const MOCK_PROPERTIES = [
  { id:1, name:"Meridian Lofts #4B", location:"Austin, TX", tag:"Tech Corridor", emoji:"🏙️", cardBg:"linear-gradient(135deg,#1C0A2E,#2D1154)", accent:"#C084FC", glow:"rgba(192,132,252,0.2)", monthlyRent:2400, totalShares:100, availableShares:34, pricePerShare:180, yieldPct:"8.2%", nextPayout:"Jun 1, 2026", raised:11880, goal:18000, owners:[{address:"0xA1b2...3c4d",pct:22},{address:"0xF9e8...7d6c",pct:18},{address:"0x5432...1aBc",pct:26}], desc:"Modern loft in Austin's tech corridor. 1BR/1BA · 750 sqft." },
  { id:2, name:"Harbor View #12", location:"Miami, FL", tag:"Beachfront", emoji:"🌊", cardBg:"linear-gradient(135deg,#0A1A2E,#0F3460)", accent:"#38BDF8", glow:"rgba(56,189,248,0.2)", monthlyRent:3800, totalShares:100, availableShares:51, pricePerShare:290, yieldPct:"10.4%", nextPayout:"Jun 1, 2026", raised:14210, goal:29000, owners:[{address:"0xC3d4...5e6f",pct:30},{address:"0xB7a6...9f0e",pct:19}], desc:"Beachfront condo with ocean views. 2BR/2BA · Fully furnished." },
  { id:3, name:"The Nash Studio", location:"Nashville, TN", tag:"Music Row", emoji:"🎵", cardBg:"linear-gradient(135deg,#1A0A00,#3D1A00)", accent:"#FB923C", glow:"rgba(251,146,60,0.2)", monthlyRent:1600, totalShares:100, availableShares:12, pricePerShare:95, yieldPct:"6.8%", nextPayout:"Jun 1, 2026", raised:8360, goal:9500, owners:[{address:"0x1122...3344",pct:45},{address:"0x5566...7788",pct:28}], desc:"Cozy studio in Music Row. High seasonal occupancy." },
];

const PAYOUTS = [
  {date:"May 1, 2026",property:"Meridian Lofts #4B",amount:52.80,shares:22},
  {date:"May 1, 2026",property:"Harbor View #12",amount:114.00,shares:30},
  {date:"Apr 1, 2026",property:"Meridian Lofts #4B",amount:52.80,shares:22},
  {date:"Apr 1, 2026",property:"Harbor View #12",amount:114.00,shares:30},
  {date:"Mar 1, 2026",property:"The Nash Studio",amount:72.00,shares:45},
];

const P="#F59E0B",BG="#07060D",CARD="#0F0D1A",BDIM="rgba(255,255,255,0.05)",MUT="#4B4565",TXT="#E2D9F3";
const fmt=n=>`$${Number(n).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const shortAddr=a=>a?`${a.slice(0,6)}...${a.slice(-4)}`:"";

const Bar=({pct,color})=>(
  <div style={{background:"#ffffff08",borderRadius:99,height:5,overflow:"hidden"}}>
    <div style={{width:`${Math.min(pct,100)}%`,height:"100%",background:color,borderRadius:99,transition:"width 1s ease"}}/>
  </div>
);
const Ring=({pct,color,size=58})=>{
  const r=(size-8)/2,c=2*Math.PI*r,d=(pct/100)*c;
  return(<svg width={size} height={size} style={{transform:"rotate(-90deg)"}}>
    <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#ffffff08" strokeWidth={5}/>
    <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={5} strokeDasharray={`${d} ${c}`} strokeLinecap="round"/>
  </svg>);
};

export default function App(){
  const [tab,setTab]=useState("explore");
  const [modal,setModal]=useState(null);
  const [qty,setQty]=useState(1);
  const [wallet,setWallet]=useState(null);
  const [provider,setProvider]=useState(null);
  const [signer,setSigner]=useState(null);
  const [tx,setTx]=useState(null);
  const [myShares,setMyShares]=useState({1:22,2:30});
  const [rentAmt,setRentAmt]=useState("");
  const [rentTx,setRentTx]=useState(null);
  const [notif,setNotif]=useState(null);
  const [usdcBalance,setUsdcBalance]=useState(null);
  const [loading,setLoading]=useState(false);

  const notify=(msg,err=false)=>{setNotif({msg,err});setTimeout(()=>setNotif(null),4500);};

  // ── Connect Wallet ──
  const connectWallet = async () => {
    try {
      if(!window.ethereum){ notify("MetaMask not found! Please install it.",true); return; }

      // Request accounts first
      await window.ethereum.request({ method: "eth_requestAccounts" });

      // Try to switch to Arc Testnet
      try {
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: ARC_TESTNET.chainId }]
        });
      } catch(switchErr) {
        // Network not added yet — add it
        if(switchErr.code === 4902 || switchErr.code === -32603) {
          try {
            await window.ethereum.request({
              method: "wallet_addEthereumChain",
              params: [ARC_TESTNET]
            });
          } catch(addErr) {
            // If it already exists with same RPC, just continue — ignore this error
            if(!addErr.message?.includes("same RPC")) {
              notify("Could not add Arc Testnet: "+addErr.message, true);
              return;
            }
          }
        }
        // For any other switch error, just continue anyway
      }

      const _provider = new ethers.BrowserProvider(window.ethereum);
      const _signer   = await _provider.getSigner();
      const _address  = await _signer.getAddress();

      setProvider(_provider);
      setSigner(_signer);
      setWallet(_address);

      // Get USDC balance
      try {
        const usdc = new ethers.Contract(USDC_ADDRESS, USDC_ABI, _provider);
        const bal  = await usdc.balanceOf(_address);
        setUsdcBalance(ethers.formatUnits(bal, 6));
      } catch(balErr) {
        setUsdcBalance("0");
      }

      notify(`✓ Wallet connected: ${shortAddr(_address)}`);
    } catch(e){
      if(e.code === 4001){
        notify("Connection rejected. Please approve in MetaMask.", true);
      } else {
        notify("Failed to connect: "+e.message, true);
      }
    }
  };

  const disconnectWallet = () => {
    setWallet(null); setSigner(null); setProvider(null); setUsdcBalance(null);
  };

  // ── Buy Shares ──
  const handleBuy = async () => {
    if(!wallet){ notify("Connect your wallet first",true); return; }
    try {
      setTx("pending");
      const usdcContract = new ethers.Contract(USDC_ADDRESS, USDC_ABI, signer);
      const contract     = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const totalCost    = BigInt(qty) * BigInt(modal.pricePerShare) * BigInt(10**6);

      notify("Step 1/2: Approving USDC spend...");
      const approveTx = await usdcContract.approve(CONTRACT_ADDRESS, totalCost);
      await approveTx.wait();

      notify("Step 2/2: Buying shares on Arc...");
      const buyTx = await contract.buyShares(modal.id, qty);
      await buyTx.wait();

      setMyShares(prev=>({...prev,[modal.id]:(prev[modal.id]||0)+qty}));
      setTx("success");
      setTimeout(()=>{setTx(null);setModal(null);notify(`✓ ${qty} share(s) of ${modal.name} purchased on Arc!`);},2000);
    } catch(e){
      setTx(null);
      notify("Transaction failed: "+e.message,true);
    }
  };

  // ── Pay Rent ──
  const handleRent = async () => {
    if(!rentAmt){ notify("Enter a rent amount",true); return; }
    if(!wallet){ notify("Connect your wallet first",true); return; }
    try {
      setRentTx("pending");
      const usdcContract = new ethers.Contract(USDC_ADDRESS, USDC_ABI, signer);
      const contract     = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const amount       = BigInt(Math.round(+rentAmt * 10**6));

      notify("Step 1/2: Approving USDC...");
      const approveTx = await usdcContract.approve(CONTRACT_ADDRESS, amount);
      await approveTx.wait();

      notify("Step 2/2: Sending rent on Arc...");
      const rentTxRes = await contract.payRent(1, amount);
      await rentTxRes.wait();

      setRentTx("success");
      notify(`✓ ${fmt(+rentAmt)} USDC rent distributed to all shareholders!`);
    } catch(e){
      setRentTx(null);
      notify("Rent payment failed: "+e.message,true);
    }
  };

  const portVal=Object.entries(myShares).reduce((s,[id,sh])=>{const p=MOCK_PROPERTIES.find(x=>x.id===+id);return s+(p?sh*p.pricePerShare:0);},0);
  const monthInc=Object.entries(myShares).reduce((s,[id,sh])=>{const p=MOCK_PROPERTIES.find(x=>x.id===+id);return s+(p?p.monthlyRent*sh/p.totalShares:0);},0);

  const TABS=[
    {id:"explore",label:"Explore",icon:"⬡"},
    {id:"portfolio",label:"Portfolio",icon:"◈"},
    {id:"tenant",label:"Pay Rent",icon:"⊡"},
    {id:"payouts",label:"Payouts",icon:"◎"},
    {id:"about",label:"About",icon:"◐"},
  ];

  return(
    <div style={{minHeight:"100vh",background:BG,color:TXT,fontFamily:"'Plus Jakarta Sans','Segoe UI',sans-serif",position:"relative",overflowX:"hidden"}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
        @keyframes fadeSlide{from{opacity:0;transform:translateX(20px)}to{opacity:1;transform:translateX(0)}}
        @keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
        input[type=number]::-webkit-inner-spin-button{-webkit-appearance:none}
        *{box-sizing:border-box;margin:0}
        ::-webkit-scrollbar{width:5px}::-webkit-scrollbar-track{background:${BG}}::-webkit-scrollbar-thumb{background:#1E1B2E;border-radius:99px}
      `}</style>

      {/* BG */}
      <div style={{position:"fixed",inset:0,zIndex:0,pointerEvents:"none",overflow:"hidden"}}>
        <div style={{position:"absolute",top:-350,left:"30%",width:900,height:700,borderRadius:"50%",background:"radial-gradient(ellipse,rgba(245,158,11,0.07) 0%,transparent 65%)"}}/>
        <div style={{position:"absolute",bottom:-200,right:"5%",width:600,height:600,borderRadius:"50%",background:"radial-gradient(ellipse,rgba(139,92,246,0.06) 0%,transparent 65%)"}}/>
        <div style={{position:"absolute",inset:0,backgroundImage:"linear-gradient(rgba(245,158,11,0.025) 1px,transparent 1px),linear-gradient(90deg,rgba(245,158,11,0.025) 1px,transparent 1px)",backgroundSize:"60px 60px"}}/>
      </div>

      {/* Toast */}
      {notif&&<div style={{position:"fixed",top:24,right:24,zIndex:9999,background:notif.err?"rgba(239,68,68,0.12)":"rgba(245,158,11,0.12)",backdropFilter:"blur(24px)",border:`1px solid ${notif.err?"rgba(239,68,68,0.4)":"rgba(245,158,11,0.4)"}`,color:notif.err?"#F87171":P,padding:"14px 22px",borderRadius:14,fontSize:13,fontWeight:600,boxShadow:"0 20px 60px rgba(0,0,0,0.3)",animation:"fadeSlide .3s ease",maxWidth:360,zIndex:9999}}>{notif.msg}</div>}

      <div style={{position:"relative",zIndex:1,maxWidth:1160,margin:"0 auto",padding:"0 24px 120px"}}>

        {/* HEADER */}
        <header style={{padding:"32px 0 0",display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:16}}>
          <div style={{display:"flex",alignItems:"center",gap:14}}>
            <div style={{width:46,height:46,borderRadius:14,background:`linear-gradient(135deg,${P},#F97316)`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,boxShadow:"0 0 32px rgba(245,158,11,0.4)"}}>⬡</div>
            <div>
              <div style={{fontSize:24,fontWeight:800,letterSpacing:"-0.04em",color:"#FFF"}}>Arc<span style={{color:P}}>Estate</span></div>
              <div style={{fontSize:10,color:MUT,letterSpacing:"0.14em",fontWeight:600,textTransform:"uppercase",marginTop:1}}>Tokenized Real Estate · Arc Testnet</div>
            </div>
          </div>
          <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
            {wallet&&usdcBalance&&(
              <div style={{background:"rgba(74,222,128,0.08)",border:"1px solid rgba(74,222,128,0.2)",borderRadius:12,padding:"9px 16px",fontSize:12,color:"#4ADE80",fontWeight:700}}>
                💵 {parseFloat(usdcBalance).toFixed(2)} USDC
              </div>
            )}
            <div style={{display:"flex",alignItems:"center",gap:8,background:"rgba(245,158,11,0.06)",border:"1px solid rgba(245,158,11,0.15)",borderRadius:12,padding:"9px 16px"}}>
              <div style={{width:7,height:7,borderRadius:"50%",background:"#4ADE80",boxShadow:"0 0 8px #4ADE80"}}/>
              <span style={{fontSize:12,color:MUT,fontWeight:600}}>Arc Testnet</span>
            </div>
            <button onClick={wallet?disconnectWallet:connectWallet} style={{background:wallet?"rgba(245,158,11,0.12)":"rgba(255,255,255,0.03)",border:`1px solid ${wallet?"rgba(245,158,11,0.4)":BDIM}`,color:wallet?P:MUT,padding:"9px 20px",borderRadius:12,cursor:"pointer",fontSize:12,fontWeight:700,transition:"all 0.25s"}}>
              {wallet?`● ${shortAddr(wallet)}`:"Connect Wallet"}
            </button>
          </div>
        </header>

        {/* NETWORK BAR */}
        <div style={{marginTop:24,background:"rgba(245,158,11,0.04)",border:"1px solid rgba(245,158,11,0.14)",borderRadius:18,padding:"16px 28px",display:"flex",gap:32,flexWrap:"wrap",alignItems:"center"}}>
          {[["Network","Arc Testnet",P],["Contract",shortAddr(CONTRACT_ADDRESS),"#A78BFA"],["Settlement","USDC",TXT],["Finality","< 1 sec",TXT],["Status","● Live","#4ADE80"]].map(([k,v,c])=>(
            <div key={k}><div style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",marginBottom:4}}>{k}</div><div style={{fontSize:13,color:c,fontWeight:700}}>{v}</div></div>
          ))}
        </div>

        {/* NAV */}
        <nav style={{display:"flex",flexWrap:"wrap",gap:6,marginTop:28,marginBottom:36}}>
          {TABS.map(n=>(
            <button key={n.id} onClick={()=>setTab(n.id)} style={{background:tab===n.id?`linear-gradient(135deg,${P},#F97316)`:"rgba(255,255,255,0.03)",color:tab===n.id?"#07060D":MUT,border:`1px solid ${tab===n.id?"transparent":BDIM}`,padding:"10px 22px",borderRadius:13,cursor:"pointer",fontSize:13,fontWeight:700,transition:"all 0.2s",boxShadow:tab===n.id?"0 4px 20px rgba(245,158,11,0.3)":"none"}}>
              {n.icon} {n.label}
            </button>
          ))}
        </nav>

        {/* ── EXPLORE ── */}
        {tab==="explore"&&(
          <div>
            <h1 style={{fontSize:34,fontWeight:800,color:"#FFF",letterSpacing:"-0.04em",marginBottom:8}}>Listed Properties</h1>
            <p style={{color:MUT,fontSize:15,marginBottom:32}}>Buy fractional shares · earn monthly USDC rent · settled on Arc</p>
            {!wallet&&<div style={{background:"rgba(245,158,11,0.06)",border:"1px solid rgba(245,158,11,0.2)",borderRadius:16,padding:"16px 22px",marginBottom:28,fontSize:13,color:P,fontWeight:600}}>⚡ Connect your wallet to buy shares and interact with the blockchain</div>}
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(340px,1fr))",gap:24}}>
              {MOCK_PROPERTIES.map(p=>{
                const funded=Math.round((p.raised/p.goal)*100),owned=myShares[p.id]||0;
                return(
                  <div key={p.id} onClick={()=>{setModal(p);setQty(1);}} style={{background:CARD,border:`1px solid ${BDIM}`,borderRadius:24,overflow:"hidden",cursor:"pointer",transition:"all 0.3s"}}
                    onMouseEnter={e=>{e.currentTarget.style.transform="translateY(-5px)";e.currentTarget.style.boxShadow=`0 30px 70px rgba(0,0,0,0.5),0 0 0 1px ${p.accent}33`;e.currentTarget.style.borderColor=p.accent+"55";}}
                    onMouseLeave={e=>{e.currentTarget.style.transform="translateY(0)";e.currentTarget.style.boxShadow="none";e.currentTarget.style.borderColor=BDIM;}}>
                    <div style={{background:p.cardBg,padding:"28px 26px 24px",position:"relative",overflow:"hidden"}}>
                      <div style={{position:"absolute",top:-40,right:-40,width:160,height:160,borderRadius:"50%",background:`radial-gradient(circle,${p.glow} 0%,transparent 70%)`,pointerEvents:"none"}}/>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                        <div style={{fontSize:44}}>{p.emoji}</div>
                        <div style={{display:"flex",flexDirection:"column",gap:6,alignItems:"flex-end"}}>
                          {owned>0&&<div style={{background:P,color:"#07060D",fontSize:10,fontWeight:800,padding:"3px 10px",borderRadius:99}}>YOU OWN {owned}%</div>}
                          {p.availableShares<=15&&<div style={{background:"rgba(251,146,60,0.2)",color:"#FB923C",border:"1px solid rgba(251,146,60,0.35)",fontSize:10,fontWeight:700,padding:"3px 10px",borderRadius:99}}>ALMOST FULL</div>}
                        </div>
                      </div>
                      <div style={{marginTop:16}}>
                        <div style={{fontSize:19,fontWeight:800,color:"#FFF",letterSpacing:"-0.02em"}}>{p.name}</div>
                        <div style={{fontSize:12,color:"rgba(255,255,255,0.35)",marginTop:4}}>📍 {p.location} · {p.tag}</div>
                      </div>
                    </div>
                    <div style={{padding:"22px 26px 26px"}}>
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:20}}>
                        {[["Monthly Rent",fmt(p.monthlyRent),p.accent],["Annual Yield",p.yieldPct,"#4ADE80"],["Per Share",fmt(p.pricePerShare),"#A78BFA"],["Available",`${p.availableShares}/100`,MUT]].map(([l,v,c])=>(
                          <div key={l} style={{background:"rgba(255,255,255,0.025)",borderRadius:12,padding:"12px 14px"}}>
                            <div style={{fontSize:9,color:MUT,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:5}}>{l}</div>
                            <div style={{fontSize:14,color:c,fontWeight:800}}>{v}</div>
                          </div>
                        ))}
                      </div>
                      <div style={{display:"flex",justifyContent:"space-between",fontSize:10,color:MUT,fontWeight:700,marginBottom:6}}><span>FUNDED</span><span style={{color:p.accent}}>{funded}%</span></div>
                      <Bar pct={funded} color={p.accent}/>
                      <div style={{marginTop:16,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                        <span style={{fontSize:11,color:MUT}}>Next payout: {p.nextPayout}</span>
                        <div style={{background:`${p.accent}15`,color:p.accent,fontSize:11,fontWeight:700,padding:"4px 12px",borderRadius:99,border:`1px solid ${p.accent}33`}}>● Occupied</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── PORTFOLIO ── */}
        {tab==="portfolio"&&(
          <div>
            <h1 style={{fontSize:34,fontWeight:800,color:"#FFF",letterSpacing:"-0.04em",marginBottom:8}}>My Portfolio</h1>
            <p style={{color:MUT,fontSize:15,marginBottom:28}}>Your fractional property holdings on Arc</p>
            {!wallet&&<div style={{background:"rgba(245,158,11,0.06)",border:"1px solid rgba(245,158,11,0.2)",borderRadius:16,padding:"16px 22px",marginBottom:24,fontSize:13,color:P,fontWeight:600}}>⚡ Connect your wallet to see your real on-chain holdings</div>}
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:16,marginBottom:32}}>
              {[[`${fmt(portVal)} USDC`,"Portfolio Value",P,"📈"],[`${fmt(monthInc)} USDC`,"Monthly Income","#A78BFA","💰"],[Object.keys(myShares).length,"Properties","#38BDF8","🏠"]].map(([v,l,c,icon])=>(
                <div key={l} style={{background:CARD,border:`1px solid ${c}22`,borderRadius:20,padding:"24px 22px"}}>
                  <div style={{fontSize:24,marginBottom:10}}>{icon}</div>
                  <div style={{fontSize:11,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",marginBottom:6}}>{l}</div>
                  <div style={{fontSize:22,fontWeight:800,color:c,letterSpacing:"-0.02em"}}>{v}</div>
                </div>
              ))}
            </div>
            {Object.entries(myShares).map(([id,sh])=>{
              const p=MOCK_PROPERTIES.find(x=>x.id===+id);if(!p)return null;
              const inc=p.monthlyRent*sh/p.totalShares;
              return(
                <div key={id} style={{background:CARD,border:`1px solid ${BDIM}`,borderRadius:20,padding:"22px 28px",display:"flex",alignItems:"center",gap:22,flexWrap:"wrap",marginBottom:14,transition:"border-color 0.2s"}}
                  onMouseEnter={e=>e.currentTarget.style.borderColor=p.accent+"44"}
                  onMouseLeave={e=>e.currentTarget.style.borderColor=BDIM}>
                  <div style={{position:"relative",width:58,height:58,flexShrink:0}}>
                    <Ring pct={sh} color={p.accent}/>
                    <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20}}>{p.emoji}</div>
                  </div>
                  <div style={{flex:1,minWidth:140}}>
                    <div style={{fontSize:16,fontWeight:800,color:"#FFF"}}>{p.name}</div>
                    <div style={{fontSize:12,color:MUT,marginTop:3}}>📍 {p.location}</div>
                  </div>
                  {[["Ownership",`${sh}%`,p.accent],["Monthly",fmt(inc),"#A78BFA"],["Yield",p.yieldPct,"#4ADE80"]].map(([l,v,c])=>(
                    <div key={l} style={{textAlign:"center",minWidth:80}}>
                      <div style={{fontSize:9,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",marginBottom:5}}>{l}</div>
                      <div style={{fontSize:20,color:c,fontWeight:800}}>{v}</div>
                    </div>
                  ))}
                  <div style={{background:`${p.accent}15`,color:p.accent,fontSize:11,fontWeight:700,padding:"6px 16px",borderRadius:99,border:`1px solid ${p.accent}33`}}>● Occupied</div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── PAY RENT ── */}
        {tab==="tenant"&&(
          <div style={{maxWidth:560}}>
            <h1 style={{fontSize:34,fontWeight:800,color:"#FFF",letterSpacing:"-0.04em",marginBottom:8}}>Pay Rent</h1>
            <p style={{color:MUT,fontSize:15,marginBottom:30}}>USDC auto-splits to all shareholders instantly on Arc</p>
            <div style={{background:CARD,border:`1px solid ${BDIM}`,borderRadius:26,padding:34}}>
              <div style={{marginBottom:22}}>
                <label style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",display:"block",marginBottom:10}}>Property</label>
                <div style={{background:"rgba(255,255,255,0.03)",border:`1px solid ${BDIM}`,borderRadius:14,padding:"14px 18px",fontSize:14,color:TXT,display:"flex",alignItems:"center",gap:10}}>🏙️ Meridian Lofts #4B — Austin, TX</div>
              </div>
              <div style={{marginBottom:22}}>
                <label style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",display:"block",marginBottom:10}}>Amount (USDC)</label>
                <div style={{position:"relative"}}>
                  <input type="number" value={rentAmt} onChange={e=>setRentAmt(e.target.value)} placeholder="2400.00"
                    style={{width:"100%",background:"rgba(255,255,255,0.03)",border:`1px solid ${BDIM}`,borderRadius:14,padding:"18px 18px 18px 48px",color:"#FFF",fontSize:22,fontWeight:800,fontFamily:"inherit",outline:"none",boxSizing:"border-box",transition:"border-color 0.2s"}}
                    onFocus={e=>e.target.style.borderColor="rgba(245,158,11,0.45)"}
                    onBlur={e=>e.target.style.borderColor=BDIM}/>
                  <span style={{position:"absolute",left:18,top:"50%",transform:"translateY(-50%)",color:P,fontSize:18,fontWeight:800}}>$</span>
                </div>
              </div>
              <div style={{background:"rgba(245,158,11,0.05)",border:"1px solid rgba(245,158,11,0.15)",borderRadius:16,padding:"18px 20px",marginBottom:24}}>
                <div style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",marginBottom:14}}>Distribution Preview</div>
                {MOCK_PROPERTIES[0].owners.map(o=>(
                  <div key={o.address} style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                    <div><div style={{fontSize:12,color:TXT,fontWeight:500}}>{o.address}</div><div style={{fontSize:10,color:MUT,marginTop:2}}>{o.pct}% ownership</div></div>
                    <div style={{fontSize:15,color:P,fontWeight:800}}>{fmt((+(rentAmt||2400)*o.pct/100))}</div>
                  </div>
                ))}
                <div style={{borderTop:"1px solid rgba(255,255,255,0.05)",marginTop:12,paddingTop:12,display:"flex",justifyContent:"space-between"}}>
                  <span style={{fontSize:11,color:MUT}}>Platform fee (2%)</span>
                  <span style={{fontSize:12,color:MUT}}>{fmt((+(rentAmt||2400)*0.02))}</span>
                </div>
              </div>
              {rentTx==="success"
                ?<div style={{textAlign:"center",padding:"28px 0"}}><div style={{fontSize:52,marginBottom:14}}>🎉</div><div style={{fontSize:20,fontWeight:800,color:"#FFF"}}>Rent Distributed!</div><div style={{fontSize:13,color:MUT,marginTop:6}}>Settled on Arc · All shareholders paid</div></div>
                :<button onClick={handleRent} disabled={rentTx==="pending"} style={{width:"100%",background:rentTx==="pending"?"rgba(245,158,11,0.25)":`linear-gradient(135deg,${P},#F97316)`,color:"#07060D",border:"none",borderRadius:14,padding:"17px",fontSize:15,fontWeight:800,cursor:rentTx?"default":"pointer",boxShadow:rentTx?"none":"0 8px 32px rgba(245,158,11,0.3)",transition:"all 0.2s"}}>
                  {rentTx==="pending"?"⏳ Processing on Arc...":`PAY ${rentAmt?fmt(+rentAmt):"RENT"} USDC`}
                </button>
              }
              <div style={{textAlign:"center",fontSize:11,color:"#1E1B2E",marginTop:14}}>Gas fee ~$0.001 USDC · Sub-second settlement on Arc</div>
            </div>
          </div>
        )}

        {/* ── PAYOUTS ── */}
        {tab==="payouts"&&(
          <div>
            <h1 style={{fontSize:34,fontWeight:800,color:"#FFF",letterSpacing:"-0.04em",marginBottom:8}}>Payout History</h1>
            <p style={{color:MUT,fontSize:15,marginBottom:30}}>All rent distributions settled on Arc Testnet</p>
            <div style={{background:CARD,border:`1px solid ${BDIM}`,borderRadius:22,overflow:"hidden"}}>
              <div style={{display:"grid",gridTemplateColumns:"1.2fr 2fr 0.8fr 1fr 1fr",padding:"14px 26px",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
                {["Date","Property","Shares","Amount","Status"].map(h=><span key={h} style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase"}}>{h}</span>)}
              </div>
              {PAYOUTS.map((p,i)=>(
                <div key={i} style={{display:"grid",gridTemplateColumns:"1.2fr 2fr 0.8fr 1fr 1fr",padding:"18px 26px",borderBottom:"1px solid rgba(255,255,255,0.03)",alignItems:"center",transition:"background 0.15s"}}
                  onMouseEnter={e=>e.currentTarget.style.background="rgba(245,158,11,0.03)"}
                  onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                  <span style={{fontSize:13,color:MUT}}>{p.date}</span>
                  <span style={{fontSize:13,color:TXT,fontWeight:500}}>{p.property}</span>
                  <span style={{fontSize:13,color:"#A78BFA",fontWeight:700}}>{p.shares}</span>
                  <span style={{fontSize:14,color:P,fontWeight:800}}>{fmt(p.amount)}</span>
                  <span><span style={{background:"rgba(74,222,128,0.1)",color:"#4ADE80",border:"1px solid rgba(74,222,128,0.25)",borderRadius:99,padding:"3px 12px",fontSize:11,fontWeight:700}}>Paid</span></span>
                </div>
              ))}
            </div>
            <div style={{marginTop:18,background:CARD,border:"1px solid rgba(245,158,11,0.2)",borderRadius:20,padding:"22px 28px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase"}}>Total Earned</div>
                <div style={{fontSize:12,color:"#1E1B2E",marginTop:3}}>All time · All properties</div>
              </div>
              <div style={{fontSize:28,color:P,fontWeight:800}}>{fmt(PAYOUTS.reduce((s,p)=>s+p.amount,0))} USDC</div>
            </div>
          </div>
        )}

        {/* ── ABOUT ── */}
        {tab==="about"&&(
          <div style={{maxWidth:820,margin:"0 auto"}}>
            <div style={{background:"linear-gradient(135deg,#1C0A2E,#2A1000)",border:"1px solid rgba(245,158,11,0.2)",borderRadius:28,padding:"52px 48px",marginBottom:24,position:"relative",overflow:"hidden",textAlign:"center"}}>
              <div style={{position:"absolute",top:-80,left:"50%",transform:"translateX(-50%)",width:500,height:300,borderRadius:"50%",background:"radial-gradient(ellipse,rgba(245,158,11,0.12) 0%,transparent 70%)",pointerEvents:"none"}}/>
              <div style={{fontSize:56,marginBottom:16}}>⬡</div>
              <h1 style={{fontSize:40,fontWeight:800,color:"#FFF",letterSpacing:"-0.04em",margin:"0 0 16px"}}>Arc<span style={{color:P}}>Estate</span></h1>
              <p style={{fontSize:16,color:MUT,lineHeight:1.85,maxWidth:560,margin:"0 auto"}}>A decentralized real estate investment platform built on <span style={{color:P,fontWeight:700}}>Arc Testnet</span> — where anyone can own a piece of a rental property and earn monthly income in USDC.</p>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20,marginBottom:20}}>
              {[{icon:"🔒",title:"The Problem",color:"#F87171",text:"Real estate is the world's best investment but locked behind huge barriers. Most people are shut out because of massive upfront costs."},{icon:"🔓",title:"Our Solution",color:"#4ADE80",text:"ArcEstate splits properties into 100 shares. Buy 1 share, earn monthly USDC rent proportional to ownership. No banks, no middlemen."}].map(({icon,title,color,text})=>(
                <div key={title} style={{background:CARD,border:`1px solid ${color}22`,borderRadius:22,padding:"28px 26px"}}>
                  <div style={{fontSize:32,marginBottom:14}}>{icon}</div>
                  <div style={{fontSize:16,fontWeight:800,color,marginBottom:12}}>{title}</div>
                  <p style={{fontSize:14,color:MUT,lineHeight:1.8,margin:0}}>{text}</p>
                </div>
              ))}
            </div>
            <div style={{background:CARD,border:`1px solid ${BDIM}`,borderRadius:22,padding:"28px 32px",marginBottom:20}}>
              <div style={{fontSize:11,color:MUT,fontWeight:700,letterSpacing:"0.14em",textTransform:"uppercase",marginBottom:20}}>Contract Info</div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
                {[["Contract Address",CONTRACT_ADDRESS,"#A78BFA"],["Network","Arc Testnet",P],["Token","USDC","#4ADE80"],["Explorer","testnet.arcscan.app","#38BDF8"]].map(([l,v,c])=>(
                  <div key={l} style={{background:"rgba(255,255,255,0.02)",borderRadius:14,padding:"14px 16px",border:`1px solid ${c}18`}}>
                    <div style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:6}}>{l}</div>
                    <div style={{fontSize:11,color:c,fontWeight:700,wordBreak:"break-all"}}>{v}</div>
                  </div>
                ))}
              </div>
            </div>
            <div style={{background:"rgba(245,158,11,0.04)",border:"1px solid rgba(245,158,11,0.18)",borderRadius:22,padding:"28px 32px",marginBottom:20}}>
              <div style={{fontSize:11,color:MUT,fontWeight:700,letterSpacing:"0.14em",textTransform:"uppercase",marginBottom:18}}>Built With</div>
              <div style={{display:"flex",flexWrap:"wrap",gap:10}}>
                {[["Solidity","#C084FC"],["Arc Testnet",P],["USDC","#4ADE80"],["React","#38BDF8"],["ethers.js","#A78BFA"],["Vite","#FB923C"],["Vercel","#FFF"],["MetaMask",P]].map(([tech,col])=>(
                  <div key={tech} style={{background:`${col}12`,border:`1px solid ${col}30`,color:col,borderRadius:99,padding:"7px 18px",fontSize:12,fontWeight:700}}>{tech}</div>
                ))}
              </div>
            </div>
            <div style={{background:"rgba(248,113,113,0.04)",border:"1px solid rgba(248,113,113,0.18)",borderRadius:18,padding:"22px 28px"}}>
              <div style={{fontSize:11,color:"#F87171",fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",marginBottom:10}}>Disclaimer</div>
              <p style={{fontSize:13,color:MUT,lineHeight:1.8,margin:0}}>ArcEstate runs on <strong style={{color:"#FFF"}}>Arc Testnet</strong>. All USDC is test currency with no real-world value. This is a proof-of-concept. Properties shown are for demonstration only.</p>
            </div>
          </div>
        )}
      </div>

      {/* BUY MODAL */}
      {modal&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.85)",backdropFilter:"blur(18px)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center",padding:20}} onClick={()=>!tx&&setModal(null)}>
          <div onClick={e=>e.stopPropagation()} style={{background:"#0F0D1A",border:`1px solid ${BDIM}`,borderRadius:28,padding:36,maxWidth:490,width:"100%",boxShadow:"0 50px 130px rgba(0,0,0,0.7)",maxHeight:"90vh",overflowY:"auto"}}>
            <div style={{background:modal.cardBg,borderRadius:20,padding:"24px 26px",marginBottom:26,position:"relative",overflow:"hidden"}}>
              <div style={{position:"absolute",top:-30,right:-30,width:140,height:140,borderRadius:"50%",background:`radial-gradient(circle,${modal.glow} 0%,transparent 70%)`}}/>
              <div style={{fontSize:44,marginBottom:12}}>{modal.emoji}</div>
              <div style={{fontSize:21,fontWeight:800,color:"#FFF",letterSpacing:"-0.03em"}}>{modal.name}</div>
              <div style={{fontSize:12,color:"rgba(255,255,255,0.35)",marginTop:4}}>📍 {modal.location} · {modal.tag}</div>
              <div style={{fontSize:13,color:"rgba(255,255,255,0.25)",marginTop:10,lineHeight:1.6}}>{modal.desc}</div>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:24}}>
              {[["Share Price",fmt(modal.pricePerShare)+" USDC",modal.accent],["Annual Yield",modal.yieldPct,"#4ADE80"],["Monthly Rent",fmt(modal.monthlyRent)+" USDC","#A78BFA"],["Available",`${modal.availableShares} shares`,MUT]].map(([k,v,c])=>(
                <div key={k} style={{background:"rgba(255,255,255,0.03)",borderRadius:14,padding:"13px 16px"}}>
                  <div style={{fontSize:9,color:MUT,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:5}}>{k}</div>
                  <div style={{fontSize:15,color:c,fontWeight:800}}>{v}</div>
                </div>
              ))}
            </div>
            <label style={{fontSize:10,color:MUT,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",display:"block",marginBottom:10}}>Shares to Buy</label>
            <div style={{display:"flex",gap:10,marginBottom:18}}>
              <button onClick={()=>setQty(q=>Math.max(1,q-1))} style={{width:46,height:46,background:"rgba(255,255,255,0.04)",border:`1px solid ${BDIM}`,borderRadius:12,color:P,fontSize:22,fontWeight:700,cursor:"pointer",flexShrink:0}}>-</button>
              <input type="number" value={qty} min={1} max={modal.availableShares} onChange={e=>setQty(Math.max(1,Math.min(+e.target.value,modal.availableShares)))} style={{flex:1,background:"rgba(255,255,255,0.04)",border:`1px solid ${BDIM}`,borderRadius:12,color:"#FFF",fontSize:20,fontWeight:800,textAlign:"center",padding:"8px",outline:"none",fontFamily:"inherit"}}/>
              <button onClick={()=>setQty(q=>Math.min(modal.availableShares,q+1))} style={{width:46,height:46,background:"rgba(255,255,255,0.04)",border:`1px solid ${BDIM}`,borderRadius:12,color:P,fontSize:22,fontWeight:700,cursor:"pointer",flexShrink:0}}>+</button>
            </div>
            <div style={{background:"rgba(245,158,11,0.06)",border:"1px solid rgba(245,158,11,0.18)",borderRadius:14,padding:"16px 18px",marginBottom:22}}>
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:8}}><span style={{fontSize:13,color:MUT}}>Total Cost</span><span style={{color:P,fontWeight:800,fontSize:16}}>{fmt(qty*modal.pricePerShare)} USDC</span></div>
              <div style={{display:"flex",justifyContent:"space-between"}}><span style={{fontSize:13,color:MUT}}>Monthly Income</span><span style={{color:"#A78BFA",fontWeight:800,fontSize:16}}>{fmt(modal.monthlyRent*qty/modal.totalShares)} USDC</span></div>
            </div>
            {tx==="success"
              ?<div style={{textAlign:"center",padding:"20px 0"}}><div style={{fontSize:52,marginBottom:12}}>🎉</div><div style={{fontSize:20,fontWeight:800,color:"#FFF"}}>Confirmed on Arc!</div><div style={{fontSize:13,color:MUT,marginTop:6}}>Shares recorded on-chain</div></div>
              :<>
                <button onClick={handleBuy} disabled={tx==="pending"} style={{width:"100%",background:tx==="pending"?"rgba(245,158,11,0.25)":`linear-gradient(135deg,${P},#F97316)`,color:"#07060D",border:"none",borderRadius:14,padding:"17px",fontSize:15,fontWeight:800,cursor:tx?"default":"pointer",boxShadow:tx?"none":"0 8px 32px rgba(245,158,11,0.3)",transition:"all 0.2s"}}>
                  {tx==="pending"?"⏳ Submitting to Arc...":`BUY ${qty} SHARE${qty>1?"S":""} - ${fmt(qty*modal.pricePerShare)} USDC`}
                </button>
                {!wallet&&<div style={{textAlign:"center",fontSize:12,color:"#F87171",marginTop:10}}>Connect your wallet first to buy shares</div>}
                <button onClick={()=>setModal(null)} style={{width:"100%",background:"transparent",border:`1px solid ${BDIM}`,color:MUT,borderRadius:14,padding:"14px",marginTop:10,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>Cancel</button>
              </>
            }
          </div>
        </div>
      )}
    </div>
  );
}
