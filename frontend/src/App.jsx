import { useState, useRef, useEffect } from 'react'
import './App.css'

const API_URL = 'http://localhost:8000'

function App() {
  // --- STATE MODELLI ---
  const [tableName, setTableName] = useState('')
  const [totalRowCount, setTotalRowCount] = useState('')
  
  const [selectedColumns, setSelectedColumns] = useState([])
  const [customColumn, setCustomColumn] = useState('')
  const [columnData, setColumnData] = useState({})
  
  const [advanced, setAdvanced] = useState(false)
  const [globalDataType, setGlobalDataType] = useState('String')
  const [resourceProfile, setResourceProfile] = useState('medium')

  const [result, setResult] = useState(null)
  const [worstColumnName, setWorstColumnName] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)

  const resultsRef = useRef(null)

  // Scroll to results when they arrive
  useEffect(() => {
    if (result && resultsRef.current) {
      setTimeout(() => {
        resultsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 100)
    }
  }, [result])

  const handleColumnToggle = (col) => {
    if (selectedColumns.includes(col)) {
      setSelectedColumns(prev => prev.filter(c => c !== col))
      const newData = { ...columnData }
      delete newData[col]
      setColumnData(newData)
    } else {
      setSelectedColumns(prev => [...prev, col])
      setColumnData(prev => ({
        ...prev,
        [col]: { uniqueKeys: '', maxFreq: '', file: null, minPart: '', maxPart: '' }
      }))
    }
  }

  const handleAddCustomColumn = (e) => {
    e.preventDefault()
    if (customColumn.trim() && !selectedColumns.includes(customColumn.trim())) {
      handleColumnToggle(customColumn.trim())
      setCustomColumn('')
    }
  }

  const handleColumnDataChange = (col, field, value) => {
    setColumnData(prev => ({
      ...prev,
      [col]: {
        ...prev[col],
        [field]: value
      }
    }))
  }

  const handleFileChange = (col, e) => {
    const file = e.target.files[0]
    if (file) {
      setColumnData(prev => ({
        ...prev,
        [col]: {
          ...prev[col],
          file: file.name
        }
      }))
    }
  }

  const isFormValid = tableName && totalRowCount && selectedColumns.length > 0 && selectedColumns.every(c => columnData[c]?.uniqueKeys && columnData[c]?.maxFreq)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setResult(null)
    setWorstColumnName(null)

    try {
      // Çarpıklık oranı en yüksek (en riskli) sütunu bul
      let worstCol = selectedColumns[0]
      let maxRatio = 0
      const totalRowsNum = parseInt(totalRowCount) || 1

      selectedColumns.forEach(col => {
        const data = columnData[col]
        const freqNum = parseInt(data.maxFreq) || 0
        const ratio = freqNum / totalRowsNum
        if (ratio > maxRatio) {
          maxRatio = ratio
          worstCol = col
        }
      })

      const targetData = columnData[worstCol]
      setWorstColumnName(worstCol)

      const minPart = targetData.minPart ? parseInt(targetData.minPart) : null
      const maxPart = targetData.maxPart ? parseInt(targetData.maxPart) : null

      const response = await fetch(`${API_URL}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          table_name: tableName,
          skew_column: worstCol,
          total_row_count: parseInt(totalRowCount),
          unique_key_count: parseInt(targetData.uniqueKeys),
          max_frequency: parseInt(targetData.maxFreq),
          min_partition: minPart,
          max_partition: maxPart,
          data_type: globalDataType,
          resource_profile: resourceProfile,
        })
      })
      
      if (!response.ok) {
        const errData = await response.json()
        throw new Error(errData.detail || 'Analiz başarısız oldu')
      }
      const data = await response.json()
      setResult(data)
    } catch (err) {
      setError(err.message || 'Sunucuya bağlanılamadı. Backend servisinin çalıştığından emin olun.')
    } finally {
      setLoading(false)
    }
  }

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const downloadScalaFile = (text) => {
    const element = document.createElement("a");
    const file = new Blob([text], {type: 'text/plain'});
    element.href = URL.createObjectURL(file);
    element.download = "SkewSense_Partition_Strategy.scala";
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  }

  // Skew risk level (backend risk_level -> sade etiket)
  const getSkewRisk = (riskLevel) => {
    if (riskLevel === 'High') return { label: 'YÜKSEK RİSK', color: 'error', icon: 'warning' }
    if (riskLevel === 'Medium') return { label: 'ORTA RİSK', color: 'secondary', icon: 'info' }
    return { label: 'DÜŞÜK RİSK', color: 'primary', icon: 'check_circle' }
  }

  // Strategy display name (Turkish translations)
  const strategyDisplay = {
    hash: { name: 'Hash Partitioning', icon: 'tag', desc: 'Dengesizlik düşük seviyede. Spark varsayılan hash bölümlendirmesi anahtarları dengeli biçimde dağıtmak için yeterlidir.' },
    range: { name: 'Range Partitioning', icon: 'sort', desc: 'Orta seviyede çarpıklık mevcut. Sıralı aralık bazlı bölümlendirme, okuma performansını ve aralık sorgularını iyileştirir.' },
    custom_salting: { name: 'Custom Salting (Tuzlama)', icon: 'architecture', desc: 'Yüksek dengesizlik ve hot-key baskınlığı tespit edildi. Anahtarlar salting ile daha homojen partition\'lara yayılmalıdır.' },
  }

  return (
    <>
      {/* Background Decorations */}
      <div className="fixed inset-0 grid-lines z-0 pointer-events-none"></div>
      <div className="fixed top-[-10%] left-[-5%] w-[40%] h-[40%] bg-primary/5 rounded-full blur-[100px] animate-pulse-slow z-0"></div>
      <div className="fixed bottom-[-10%] right-[-5%] w-[40%] h-[40%] bg-secondary/5 rounded-full blur-[100px] animate-pulse-slow z-0"></div>

      {/* Floating Particles */}
      <div className="particle animate-float" style={{ top: '15%', left: '10%', animationDelay: '0s' }}></div>
      <div className="particle animate-float" style={{ top: '65%', left: '85%', animationDelay: '-5s' }}></div>
      <div className="particle animate-float" style={{ top: '40%', left: '45%', animationDelay: '-12s' }}></div>
      <div className="particle animate-float" style={{ top: '80%', left: '25%', animationDelay: '-8s' }}></div>
      <div className="particle animate-float" style={{ top: '20%', left: '75%', animationDelay: '-15s' }}></div>

      <div className="relative z-10 flex flex-col min-h-screen">
        
        {/* Main Content */}
        <main className="flex-grow pb-24 px-6 md:px-12 max-w-7xl mx-auto w-full pt-16 md:pt-24">
          
          {/* Hero Section: Logo Left, Form Right */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start mb-20">
            
            {/* Left Column: Branding and Explanation */}
            <section className="lg:col-span-5 flex flex-col gap-10">
              <div className="flex flex-col items-center gap-4 text-center">
                <div className="relative group shrink-0">
                  <div className="absolute inset-0 bg-white/40 rounded-full blur-2xl group-hover:bg-white/60 transition-all duration-700"></div>
                  <img
                    alt="SkewSense Logo"
                    className="h-40 w-40 md:h-48 md:w-48 object-contain relative transition-transform duration-500 hover:scale-105"
                    src="/logo_transparent.png"
                  />
                </div>
                <div className="pt-2">
                  <h1 className="font-headline text-5xl md:text-6xl font-extrabold tracking-tight text-on-surface drop-shadow-sm leading-none">
                    Skew<span style={{ color: '#5aa834' }}>Sense</span>
                  </h1>
                  <div className="flex items-center justify-center gap-4 mt-4">
                    <div className="h-[1px] w-12 bg-gradient-to-r from-transparent to-primary/40"></div>
                    <span className="font-label text-xs uppercase tracking-[0.3em] text-primary/70 font-bold">
                      Akıllı Veri Dengeleme
                    </span>
                    <div className="h-[1px] w-12 bg-gradient-to-l from-transparent to-primary/40"></div>
                  </div>
                </div>
              </div>

              {/* Decision Logic Explainability Card */}
              <div className="glass-card rounded-3xl p-6 border-l-4 border-primary shadow-lg shadow-primary/5">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-primary text-2xl">science</span>
                  </div>
                  <div>
                    <h3 className="font-label text-sm font-extrabold text-on-surface mb-2 tracking-widest uppercase">
                      Bu Platform Ne Yapar?
                    </h3>
                    <p className="text-on-surface-variant text-sm leading-relaxed">
                      Büyük veri işleme (Spark vb.) dağıtık sistemlerinde sıklıkla karşılaşılan <span className="text-primary font-bold">Veri Çarpıklığı (Data Skew)</span> sorununu analiz eder. 
                      En riskli sütun üzerinden <span className="font-semibold italic">Çarpıklık Katsayısını</span> hesaplar ve performansı artırmak için en uygun partition stratejisini, Makine Öğrenmesi (ML) önerisiyle birlikte saniyeler içinde sunar.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Right Column: Analysis Form */}
            <section className="lg:col-span-7">
              <div className="glass-card rounded-3xl p-8 border border-white/40 shadow-xl shadow-primary/5">
                <header className="mb-8">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="material-symbols-outlined text-primary text-sm">settings_input_component</span>
                    <span className="font-label text-[10px] font-bold uppercase tracking-widest text-primary">Yapılandırma</span>
                  </div>
                  <h2 className="font-headline text-3xl font-extrabold tracking-tight text-on-surface">
                    Analiz Parametreleri
                  </h2>
                </header>

                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* Tablo Adı & Toplam Satır Sayısı */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2 group">
                      <label className="font-label text-[10px] uppercase tracking-wider text-on-surface-variant/70 ml-1 font-bold transition-colors group-focus-within:text-primary">
                        Tablo Adı
                      </label>
                      <input
                        type="text"
                        className="w-full bg-white/50 border border-gray-400/60 shadow-sm focus:border-primary/50 focus:ring-4 focus:ring-primary/5 text-on-surface p-3.5 rounded-2xl transition-all placeholder:text-outline/40 font-label outline-none text-sm"
                        placeholder="Örn. satis_hareketleri"
                        value={tableName}
                        onChange={e => setTableName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-2 group">
                      <label className="font-label text-[10px] uppercase tracking-wider text-on-surface-variant/70 ml-1 font-bold transition-colors group-focus-within:text-primary">
                        Toplam Satır Sayısı
                      </label>
                      <input
                        type="number"
                        className="w-full bg-white/50 border border-gray-400/60 shadow-sm focus:border-primary/50 focus:ring-4 focus:ring-primary/5 text-on-surface p-3.5 rounded-2xl transition-all placeholder:text-outline/40 font-label outline-none text-sm"
                        placeholder="Örn. 120000000"
                        value={totalRowCount}
                        onChange={e => setTotalRowCount(e.target.value)}
                        min="1"
                        required
                      />
                    </div>
                  </div>

                  {/* Sütun Seçimi */}
                  <div className="space-y-3">
                    <label className="font-label text-[10px] uppercase tracking-wider text-on-surface-variant/70 ml-1 font-bold">
                      Skew Analizi Yapılacak Sütunlar
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {selectedColumns.length === 0 && (
                        <span className="text-xs text-on-surface-variant/70 italic py-2 px-1">Henüz sütun eklenmedi. Kutuya sütun adı yazarak ekleyin.</span>
                      )}
                      {selectedColumns.map(col => (
                        <button
                          type="button"
                          key={col}
                          onClick={() => handleColumnToggle(col)}
                          className="px-4 py-2 font-label text-xs rounded-xl border transition-all duration-300 flex items-center gap-2 bg-primary/10 border-primary text-primary font-bold shadow-sm group relative overflow-hidden"
                          title="Kaldırmak için tıklayın"
                        >
                          <span className="material-symbols-outlined text-[14px]">check</span>
                          {col}
                        </button>
                      ))}
                    </div>
                    
                    {/* Sütun Ekleme Inputu */}
                    <div className="flex gap-2 mt-2">
                      <input
                        type="text"
                        className="flex-grow bg-white/50 border border-gray-400/60 shadow-sm focus:border-primary/50 text-on-surface p-2.5 rounded-xl text-sm placeholder:text-outline/40 outline-none"
                        placeholder="Diğer sütun adı girin..."
                        value={customColumn}
                        onChange={e => setCustomColumn(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleAddCustomColumn(e)}
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomColumn}
                        disabled={!customColumn.trim()}
                        className="bg-primary/20 text-primary hover:bg-primary hover:text-white px-4 py-2 rounded-xl transition-colors disabled:opacity-50 font-bold text-sm"
                      >
                       Ekle
                      </button>
                    </div>
                  </div>

                  {/* Dinamik Alanlar */}
                  {selectedColumns.length > 0 && (
                    <div className="space-y-4 pt-2">
                      <label className="font-label text-[10px] uppercase tracking-wider text-primary ml-1 font-bold">
                        Sütun Metrikleri
                      </label>
                      <div className="space-y-4 max-h-[350px] overflow-y-auto pr-2 custom-scrollbar">
                        {selectedColumns.map(col => (
                          <div key={col} className="bg-white/30 border border-white/40 p-4 rounded-2xl relative">
                            <button
                              type="button"
                              onClick={() => handleColumnToggle(col)}
                              className="absolute top-3 right-3 text-on-surface-variant/50 hover:text-error transition-colors"
                            >
                              <span className="material-symbols-outlined text-sm">close</span>
                            </button>
                            <h4 className="font-headline font-bold text-sm text-on-surface mb-3 flex items-center gap-2">
                              <span className="material-symbols-outlined text-primary text-[16px]">table_chart_view</span>
                              Sütun: {col}
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-1">
                                <label className="text-[10px] text-on-surface-variant font-semibold">Benzersiz Anahtar (Unique Keys)*</label>
                                <input
                                  type="number"
                                  className="w-full bg-white/50 border border-gray-400/60 shadow-sm focus:border-primary/50 text-on-surface p-2.5 rounded-xl text-sm outline-none"
                                  placeholder="Örn. 15000"
                                  value={columnData[col]?.uniqueKeys || ''}
                                  onChange={e => handleColumnDataChange(col, 'uniqueKeys', e.target.value)}
                                  required
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[10px] text-on-surface-variant font-semibold">En Yüksek Frekans (Max Freq)*</label>
                                <input
                                  type="number"
                                  className="w-full bg-white/50 border border-gray-400/60 shadow-sm focus:border-primary/50 text-on-surface p-2.5 rounded-xl text-sm outline-none"
                                  placeholder="Örn. 850000"
                                  value={columnData[col]?.maxFreq || ''}
                                  onChange={e => handleColumnDataChange(col, 'maxFreq', e.target.value)}
                                  required
                                />
                              </div>

                              {/* CSV Yükleme (Opsiyonel) */}
                              <div className="space-y-1 sm:col-span-2">
                                <label className="text-[10px] text-on-surface-variant font-semibold">Örnek Veri Yükle (CSV - İsteğe Bağlı)</label>
                                <div className="flex items-center gap-2">
                                  <label className="flex-grow flex items-center justify-center gap-2 border border-dashed border-primary/30 bg-primary/5 hover:bg-primary/10 text-primary py-2.5 px-4 rounded-xl cursor-pointer transition-colors text-xs font-bold">
                                    <span className="material-symbols-outlined text-[16px]">upload_file</span>
                                    {columnData[col]?.file ? columnData[col].file : 'Dosya Seç (Max 50k satır)'}
                                    <input type="file" accept=".csv" className="hidden" onChange={(e) => handleFileChange(col, e)} />
                                  </label>
                                </div>
                              </div>
                              
                              {/* Partition Range for column (Advanced/Optional) */}
                              {advanced && (
                                <>
                                  <div className="space-y-1">
                                    <label className="text-[10px] text-on-surface-variant font-semibold">Min Partition</label>
                                    <input
                                      type="number"
                                      className="w-full bg-white/50 border border-gray-400/60 shadow-sm p-2.5 rounded-xl text-sm outline-none"
                                      placeholder="Örn. 16"
                                      value={columnData[col]?.minPart || ''}
                                      onChange={e => handleColumnDataChange(col, 'minPart', e.target.value)}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] text-on-surface-variant font-semibold">Max Partition</label>
                                    <input
                                      type="number"
                                      className="w-full bg-white/50 border border-gray-400/60 shadow-sm p-2.5 rounded-xl text-sm outline-none"
                                      placeholder="Örn. 128"
                                      value={columnData[col]?.maxPart || ''}
                                      onChange={e => handleColumnDataChange(col, 'maxPart', e.target.value)}
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* İleri Seviye / Opsiyonel Ayarlar */}
                  <div>
                    <button 
                      type="button"
                      onClick={() => setAdvanced(!advanced)}
                      className="flex items-center gap-2 text-on-surface-variant text-xs font-bold hover:text-primary transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px] transition-transform duration-300" style={{transform: advanced ? 'rotate(90deg)' : 'rotate(0deg)'}}>chevron_right</span>
                      İleri Seviye / Opsiyonel Seçenekler (Data Type, Resource Profile)
                    </button>
                    
                    {advanced && (
                      <div className="mt-3 p-4 bg-white/20 border border-white/30 rounded-2xl grid grid-cols-1 md:grid-cols-2 gap-4 animate-slide-up">
                        <div className="space-y-1">
                          <label className="text-[10px] text-on-surface-variant font-semibold">Sütun Veri Tipi</label>
                          <select 
                            value={globalDataType}
                            onChange={(e) => setGlobalDataType(e.target.value)}
                            className="w-full bg-white/50 border border-gray-400/60 shadow-sm focus:border-primary/50 text-on-surface p-2.5 rounded-xl text-sm outline-none cursor-pointer"
                          >
                            <option value="String">String</option>
                            <option value="Integer">Integer / Long</option>
                            <option value="Date">Date / Timestamp</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-on-surface-variant font-semibold">Resource Profile (CPU / RAM)</label>
                          <select 
                            value={resourceProfile}
                            onChange={(e) => setResourceProfile(e.target.value)}
                            className="w-full bg-white/50 border border-gray-400/60 shadow-sm focus:border-primary/50 text-on-surface p-2.5 rounded-xl text-sm outline-none cursor-pointer"
                          >
                            <option value="low">Low</option>
                            <option value="medium">Medium</option>
                            <option value="high">High</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-4 flex items-center gap-4">
                    <button
                      type="submit"
                      disabled={!isFormValid || loading}
                      className="bg-[#5aa834] hover:bg-[#4d942a] text-white font-headline font-bold py-4 px-8 rounded-2xl shadow-lg shadow-[#5aa834]/30 hover:shadow-[#5aa834]/50 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-300 flex items-center justify-center gap-3 w-full disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                    >
                      <span>{loading ? 'Analiz Ediliyor...' : 'Analizi Başlat'}</span>
                      <span className="material-symbols-outlined text-xl">blur_on</span>
                    </button>
                    {loading && (
                      <div className="flex items-center justify-center w-12 h-12 border-[3px] border-primary/10 border-t-primary rounded-full spinner-ring flex-shrink-0"></div>
                    )}
                  </div>
                </form>

                {error && (
                  <div className="mt-6 bg-error-container/50 backdrop-blur-sm border border-error/20 rounded-2xl p-4 flex items-center gap-3">
                    <span className="material-symbols-outlined text-error">error</span>
                    <span className="text-on-error-container text-sm font-label">{error}</span>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Bottom Row: Results Section Target */}
          <div ref={resultsRef} className="scroll-mt-10 min-h-[400px]">
            {result && (
              <div className="animate-slide-up flex flex-col gap-8">
                <div className="flex items-center gap-4 mb-2">
                  <div className="h-8 w-2 bg-primary rounded-full"></div>
                  <h2 className="font-headline text-4xl font-extrabold text-on-surface tracking-tight">
                    Analiz Sonuçları
                  </h2>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                  {/* Left Results Column: Metrics & Comparison */}
                  <div className="lg:col-span-5 flex flex-col gap-6">
                    {/* Skew Ratio Card */}
                    <div className="glass-card rounded-3xl p-8 flex flex-col justify-between min-h-[220px] border-t-4 border-t-primary shadow-xl shadow-primary/5">
                      <div className="flex justify-between items-start">
                        <span className="font-label text-xs uppercase tracking-widest text-on-surface-variant/80 font-bold">
                          Genel Çarpıklık Düzeyi
                        </span>
                        <span className={`bg-${getSkewRisk(result.risk_level).color}/10 text-${getSkewRisk(result.risk_level).color} text-[10px] font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5 uppercase tracking-tighter`}>
                          <span className="material-symbols-outlined text-xs">{getSkewRisk(result.risk_level).icon}</span>
                          {getSkewRisk(result.risk_level).label}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-6 mt-4">
                        <div>
                          <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant/80 font-bold block mb-1">
                            Skew Ratio
                          </span>
                          <span className="font-headline text-4xl md:text-5xl font-black text-on-surface tracking-tighter">
                            {result.skew_ratio.toFixed(result.skew_ratio < 0.01 ? 4 : 2)}
                          </span>
                        </div>
                        <div>
                          <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant/80 font-bold block mb-1">
                            Imbalance Ratio
                          </span>
                          <span className="font-headline text-3xl md:text-4xl font-black text-on-surface tracking-tighter">
                            {result.imbalance_ratio.toFixed(2)}
                          </span>
                        </div>
                      </div>
                      
                      {worstColumnName && (
                        <div className="mt-4 p-3 bg-error/10 border border-error/20 rounded-xl flex items-center gap-2">
                          <span className="material-symbols-outlined text-error text-sm">warning</span>
                          <p className="text-xs font-bold text-on-surface">En Riskli Sütun: <span className="text-error">{worstColumnName}</span></p>
                        </div>
                      )}

                      <div className="w-full bg-primary/10 h-2.5 rounded-full overflow-hidden mt-6">
                        <div
                          className="bg-gradient-to-r from-primary to-secondary h-full rounded-full shadow-[0_0_12px_rgba(0,108,75,0.4)] transition-all duration-1000"
                          style={{ width: `${Math.min(result.skew_ratio * 100, 100)}%` }}
                        ></div>
                      </div>
                    </div>

                    {/* AI Insight Card */}
                    <div className="glass-card rounded-3xl p-6 border-l-4 border-secondary shadow-lg shadow-primary/5">
                      <div className="flex items-start gap-4">
                        <div className="w-10 h-10 rounded-xl bg-secondary/10 flex items-center justify-center flex-shrink-0">
                          <span className="material-symbols-outlined text-secondary text-xl">psychology</span>
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-2">
                            <h3 className="font-label text-xs font-extrabold text-on-surface tracking-widest uppercase">
                              Yapay Zeka Kararı
                            </h3>
                            <span className="font-label text-xs font-bold text-secondary">
                              Güven Düzeyi: {result.confidence_level}
                            </span>
                          </div>
                          <p className="text-on-surface-variant text-sm leading-relaxed mb-2 font-semibold">
                            Model Analizi: {strategyDisplay[result.recommended_strategy]?.desc}
                          </p>
                          <p className="text-on-surface-variant text-xs leading-relaxed opacity-80 border-t border-white/20 pt-2">
                            {result.short_explanation}
                          </p>
                        </div>
                      </div>
                    </div>

                  </div>

                  {/* Right Results Column: Strategy, Code & Implementation Guide */}
                  <div className="lg:col-span-7 flex flex-col gap-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                      {/* Strategy Card */}
                      <div className="glass-card rounded-3xl p-6 flex flex-col justify-center shadow-lg shadow-primary/5">
                        <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant/80 block mb-3 font-bold">
                          Önerilen Partition Stratejisi
                        </span>
                        <div className="flex items-center justify-between">
                            <span className="bg-gradient-to-r from-secondary-container/80 to-primary-container/80 backdrop-blur-md text-on-secondary-container font-label text-xs md:text-sm font-extrabold px-4 py-2 rounded-xl border border-white/50 shadow-sm">
                            {strategyDisplay[result.recommended_strategy]?.name || result.recommended_strategy}
                          </span>
                          <span className="material-symbols-outlined text-primary text-3xl opacity-50">
                            {strategyDisplay[result.recommended_strategy]?.icon || 'settings'}
                          </span>
                        </div>
                      </div>

                      {/* Partition Tasks Card */}
                      <div className="glass-card rounded-3xl p-6 flex flex-col justify-center shadow-lg shadow-primary/5">
                        <span className="font-label text-[10px] uppercase tracking-widest text-on-surface-variant/80 block mb-2 font-bold">
                          Önerilen Paralellik Faktörü (Tasks)
                        </span>
                        <div className="flex items-end justify-between">
                          <span className="font-headline text-4xl font-bold text-on-surface leading-none">
                            {result.recommended_partition_count.toLocaleString()}
                          </span>
                          <span className="material-symbols-outlined text-secondary text-3xl opacity-50">account_tree</span>
                        </div>
                      </div>
                    </div>

                    {/* Spark Code Block */}
                    <div className="glass-card rounded-3xl overflow-hidden flex flex-col shadow-2xl shadow-primary/10 border border-white/60">
                      <div className="bg-white/40 backdrop-blur-xl px-4 py-3 sm:px-6 sm:py-4 flex justify-between items-center border-b border-white/20">
                        <div className="flex items-center gap-3">
                          <div className="flex gap-1.5">
                            <span className="w-3 h-3 rounded-full bg-red-400/80"></span>
                            <span className="w-3 h-3 rounded-full bg-amber-400/80"></span>
                            <span className="w-3 h-3 rounded-full bg-green-400/80"></span>
                          </div>
                          <div className="h-4 w-[1px] bg-outline/10 mx-2"></div>
                          <span className="font-label text-[10px] text-on-surface-variant font-extrabold tracking-[0.2em] uppercase hidden sm:block">
                            Spark Scala Kodu
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                            onClick={() => downloadScalaFile(result.generated_scala_code)}
                            className="flex items-center gap-2 text-on-surface-variant hover:text-primary font-label text-[10px] font-extrabold hover:bg-primary/5 px-3 py-1.5 rounded-lg transition-colors tracking-widest"
                            title="Scala dosyasını indir"
                          >
                            <span className="material-symbols-outlined text-sm">download</span>
                            <span className="hidden sm:inline">.SCALA İNDİR</span>
                          </button>
                          <button
                            onClick={() => copyToClipboard(result.generated_scala_code)}
                            className="flex items-center gap-2 text-primary font-label text-[10px] font-extrabold hover:bg-primary/5 px-3 py-1.5 rounded-lg transition-colors tracking-widest"
                          >
                            <span className="material-symbols-outlined text-sm">
                              {copied ? 'check' : 'content_copy'}
                            </span>
                            {copied ? 'KOPYALANDI!' : 'KODU KOPYALA'}
                          </button>
                        </div>
                      </div>
                      <div className="p-6 sm:p-8 bg-white/5 relative overflow-auto max-h-[300px] custom-scrollbar">
                        <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 blur-[40px] rounded-full -translate-y-1/2 translate-x-1/2"></div>
                        <pre className="font-label text-xs sm:text-sm leading-relaxed text-on-surface-variant selection:bg-primary/20 relative z-10 whitespace-pre-wrap">
                          {result.generated_scala_code}
                        </pre>
                      </div>
                    </div>
                    
                  </div>
                </div>

                {/* Additional Info Section */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  {/* Comparison Table */}
                  <div className="glass-card rounded-3xl p-6 shadow-lg shadow-primary/5 border border-white/30 h-full">
                    <h3 className="flex items-center gap-2 font-headline font-extrabold text-on-surface mb-6 text-lg">
                      <span className="material-symbols-outlined text-primary">analytics</span>
                      Karşılaştırma Tablosu
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-white/20">
                            <th className="pb-3 text-on-surface-variant font-bold">Kriter</th>
                            <th className="pb-3 text-on-surface-variant font-bold uppercase text-[11px] tracking-wider px-2">Statik Yöntem (Hash)</th>
                            <th className="pb-3 text-primary font-extrabold uppercase text-[11px] tracking-wider px-2 bg-primary/5 rounded-t-lg">ML Önerisi ({strategyDisplay[result.recommended_strategy]?.name})</th>
                          </tr>
                        </thead>
                        <tbody className="text-on-surface-variant/90">
                          <tr className="border-b border-white/5">
                            <td className="py-3 font-semibold">Görev (Task) Dağılımı</td>
                            <td className="py-3 px-2">Dengesiz (Straggler riski)</td>
                            <td className="py-3 px-2 text-on-surface font-semibold bg-primary/5">Dengeli ve optimize edildi</td>
                          </tr>
                          <tr className="border-b border-white/5">
                            <td className="py-3 font-semibold">OOM (Bellek Aşımı) Riski</td>
                            <td className="py-3 px-2 text-error">Yüksek (Hot-key var)</td>
                            <td className="py-3 px-2 text-[#5aa834] font-bold bg-primary/5">Minimize Edildi</td>
                          </tr>
                          <tr>
                            <td className="py-3 font-semibold">Beklenen Etki</td>
                            <td className="py-3 px-2">Belirsiz / Statik</td>
                            <td className="py-3 px-2 text-[#5aa834] font-bold bg-primary/5 rounded-b-lg">
                              {result.risk_level === 'High'
                                ? 'Yüksek iyileşme potansiyeli'
                                : result.risk_level === 'Medium'
                                  ? 'Orta düzey iyileşme potansiyeli'
                                  : 'Sınırlı iyileşme potansiyeli'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Step by Step Guide */}
                  <div className="glass-card rounded-3xl p-6 shadow-lg shadow-primary/5 border border-white/30 h-full">
                    <h3 className="flex items-center gap-2 font-headline font-extrabold text-on-surface mb-6 text-lg">
                      <span className="material-symbols-outlined text-secondary">integration_instructions</span>
                      Adım Adım Uygulama Rehberi
                    </h3>
                    <ol className="relative border-l border-white/30 ml-3 space-y-6">                  
                        <li className="ml-6">
                            <span className="absolute flex items-center justify-center w-6 h-6 bg-primary/20 rounded-full -left-3 ring-4 ring-[#e9ebe0]">
                                <span className="material-symbols-outlined text-[12px] text-primary">content_copy</span>
                            </span>
                            <h4 className="flex items-center mb-1 text-sm font-bold text-on-surface">1. Kodu Alın</h4>
                            <p className="text-xs text-on-surface-variant">Yukarıdaki kod penceresinden "Kodu Kopyala" veya "İndir" seçeneklerinden birini kullanın.</p>
                        </li>
                        <li className="ml-6">
                            <span className="absolute flex items-center justify-center w-6 h-6 bg-secondary/20 rounded-full -left-3 ring-4 ring-[#e9ebe0]">
                                <span className="material-symbols-outlined text-[12px] text-secondary">terminal</span>
                            </span>
                            <h4 className="flex items-center mb-1 text-sm font-bold text-on-surface">2. Spark Session'a Entegre Edin</h4>
                            <p className="text-xs text-on-surface-variant">Kodu Spark Scala kodunuzun veri okuma aşamasından (<code>spark.read...</code>) hemen sonraya ekleyin.</p>
                        </li>
                        <li className="ml-6">
                            <span className="absolute flex items-center justify-center w-6 h-6 bg-primary/20 rounded-full -left-3 ring-4 ring-[#e9ebe0]">
                                <span className="material-symbols-outlined text-[12px] text-primary">edit_document</span>
                            </span>
                            <h4 className="flex items-center mb-1 text-sm font-bold text-on-surface">3. Değişkenleri Düzenleyin</h4>
                            <p className="text-xs text-on-surface-variant">Kodda yer alan <code>df</code> veya kolon isimlerini kendi <span className="font-bold">{tableName || 'tablonuz'}</span> DataFrame yapınıza göre değiştirin.</p>
                        </li>
                        <li className="ml-6">
                            <span className="absolute flex items-center justify-center w-6 h-6 bg-secondary/20 rounded-full -left-3 ring-4 ring-[#e9ebe0]">
                                <span className="material-symbols-outlined text-[12px] text-secondary">monitor_heart</span>
                            </span>
                            <h4 className="flex items-center mb-1 text-sm font-bold text-on-surface">4. Sonuçları Gözlemleyin</h4>
                            <p className="text-xs text-on-surface-variant">Job'ı çalıştırın ve <strong>Spark UI (Port 4040)</strong> üzerinden task dağılış eğrisinin dengelendiğini teyit edin.</p>
                        </li>
                    </ol>
                  </div>
                </div>

              </div>
            )}
          </div>
        </main>

        {/* Footer */}
        <footer className="w-full flex flex-col items-center gap-6 mt-auto py-12 bg-white/30 backdrop-blur-xl border-t border-white/20">
           <div className="flex items-center gap-3">
            <span className="text-on-surface font-headline font-extrabold tracking-tight">SkewSense</span>
            <span className="w-1.5 h-1.5 bg-primary/30 rounded-full"></span>
            <span className="font-label text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/50 font-bold">
              Fırat Üniversitesi Bitirme Projesi &middot; 2026
            </span>
          </div>
        </footer>
      </div>
    </>
  )
}

export default App
