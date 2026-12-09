import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getLocales } from 'expo-localization';
import { kv } from './kv';

/**
 * English, Marathi (priority for Mauli Masale) and Hindi.
 * Marathi and Hindi strings are a first draft and should be reviewed by a native speaker before launch.
 */
const en = {
  appName: 'BSL Store',
  common: {
    category: 'Category', billMode: 'Bill', charges: 'Transport / other charges', scan: 'Scan', allowCamera: 'Allow camera', cameraNeeded: 'Camera permission is needed to scan barcodes.', activate: 'Activate', deactivate: 'Deactivate', yesterday: 'Yesterday', week: 'This week', month: 'This month', lastMonth: 'Last month',
    save: 'Save', cancel: 'Cancel', next: 'Next', back: 'Back', search: 'Search', add: 'Add', done: 'Done', confirm: 'Confirm',
    total: 'Total', qty: 'Qty', rate: 'Rate', amount: 'Amount', reason: 'Reason', notes: 'Notes', optional: 'optional',
    savedOnPhone: 'Saved on this phone ✓', loading: 'Loading…', none: 'Nothing here yet', phone: 'Phone', name: 'Name',
    remove: 'Remove', edit: 'Edit', yes: 'Yes', no: 'No', all: 'All', today: 'Today', retry: 'Try again',
  },
  sync: {
    synced: 'Synced', syncing: 'Syncing…', offline: 'Offline', pending: '{{count}} changes waiting for internet',
    failed: 'Sync failed · retrying', attention: 'Needs attention ({{count}})', lastSynced: 'Last synced {{time}}', never: 'Not synced yet',
    syncNow: 'Sync now', details: 'Details', relogin: 'Log in again to sync', stale: 'Stock last updated {{time}}. Other staff sales may not be counted yet.',
    problems: 'Sync problems', conflicts: 'Conflicts to review', keepTheirs: 'Keep saved value', useMine: 'Use this value',
  },
  welcome: { title: 'Welcome', chooseLanguage: 'Choose your language', register: 'Register my business', employee: 'I am an employee', ownerLogin: 'Owner login' },
  auth: {
    businessName: 'Business name', yourName: 'Your name', password: 'Password', category: 'Business type', city: 'City / town',
    businessCode: 'Business code', pin: '6-digit PIN', login: 'Log in', register: 'Create business', unlock: 'Unlock',
    enterPin: 'Enter your PIN', enterPassword: 'Enter your password', wrong: 'Wrong PIN or password', firstTimeOnline: 'First login needs internet.',
    downloading: 'Downloading your business data…', codeShare: 'Share this code with your staff so they can log in.',
  },
  categories: { SPICES: 'Spices', GROCERY: 'Grocery', DRY_FRUITS: 'Dry fruits', DISTRIBUTOR: 'Distributor', GENERAL: 'General store', MANUFACTURER: 'Manufacturer', OTHER: 'Other' },
  tabs: { home: 'Home', stock: 'Stock', orders: 'Orders', delivery: 'Delivery', retailers: 'Retailers', more: 'Settings' },
  home: {
    quick: 'Quick actions', newSale: 'New sale', newOrder: 'New order', addPurchase: 'Add purchase', updateStock: 'Update stock',
    createDelivery: 'Create delivery', pendingPayments: 'Pending payments', todayRetail: 'Retail sales today', todayWholesale: 'Wholesale delivered',
    todayCash: 'Cash collected', attention: 'Needs attention', lowStock: 'Low stock', outOfStock: 'Out of stock', negativeStock: 'Negative stock',
    toPrepare: 'Orders to prepare', ready: 'Ready for delivery', tripsActive: 'Trips in progress', outstanding: 'To collect from retailers',
    myOrdersToday: 'My orders today', myTrips: "Today's trips", hello: 'Namaste, {{name}}',
  },
  stock: {
    available: 'Available', onHand: 'In store', reserved: 'Reserved', low: 'Low', out: 'Out', negative: 'Negative', addProduct: 'Add product',
    history: 'History', adjust: 'Correct stock', damaged: 'Mark damaged', counted: 'Counted quantity', byLocation: 'Stock by location',
    purchased: 'Purchased', sold: 'Sold', delivered: 'Delivered', returned: 'Returned', value: 'Stock value', reasonRequired: 'Reason is required',
  },
  product: {
    editPrices: 'Edit prices',
    name: 'Product name', localName: 'Name in Marathi', source: 'Source', IN_HOUSE: 'Made by us', EXTERNAL: 'Brand / supplier', LOCAL_THIRD_PARTY: 'Local third-party',
    baseUnit: 'Sold by', g: 'Weight (kg / g)', ml: 'Volume (L / ml)', pcs: 'Pieces / packets', variant: 'Size / variant', retailPrice: 'Retail price',
    wholesalePrice: 'Wholesale price', purchasePrice: 'Purchase price', perUnit: 'per {{unit}}', minStock: 'Low stock alert at', openingStock: 'Opening stock',
    barcode: 'Barcode', addVariant: 'Add another size', brand: 'Brand',
  },
  retail: { reverse: 'Reverse this sale', reversed: 'Reversed', title: 'Quick retail sale', frequent: 'Frequently sold', saveStockOut: 'Save stock-out ({{count}})', reduced: 'Stock reduced for {{count}} items', empty: 'Tap a product to add it' },
  retailer: { title: 'Retailers', add: 'Add retailer', shopName: 'Shop name', owner: 'Owner', village: 'Village / area', address: 'Address', balance: 'Balance', openingBalance: 'Opening balance', ledger: 'Ledger', orders: 'Orders', addVillage: 'Add village', newVillage: 'New village name', call: 'Call' },
  order: {
    new: 'New order', pickRetailer: 'Choose retailer', addProducts: 'Add products', review: 'Review', saveOrder: 'Save order', saved: 'Order saved on phone',
    lastOrder: 'Last order', repeat: 'Repeat last order', status: 'Status', timeline: 'History', cancel: 'Cancel order', cancelReason: 'Why cancel?',
    lockedOnTrip: 'This order is on a delivery trip. Changes happen on the delivery bill.', markPrepared: 'Mark ready',
    DRAFT: 'Draft', CONFIRMED: 'Confirmed', PENDING_PREPARATION: 'To prepare', READY_FOR_DELIVERY: 'Ready', ASSIGNED_TO_DELIVERY: 'On trip',
    PARTIALLY_DELIVERED: 'Partly delivered', DELIVERED: 'Delivered', CANCELLED: 'Cancelled', notSynced: 'Not synced yet',
  },
  trip: {
    returned: 'Back in store', returnHint: 'Tap a product if less came back to the store than is left in the vehicle.',
    new: 'New delivery trip', date: 'Date', vehicle: 'Vehicle', driver: 'Driver', villages: 'Villages', orders: 'Orders', create: 'Create trip',
    required: 'Products required', loading: 'Loading sheet', inStore: 'In store', loaded: 'Loaded', remaining: 'Remaining', required_short: 'Required',
    markAll: 'Mark all loaded', unavailable: 'Not available', confirmLoading: 'Confirm loading', shortages: 'Shortages', acknowledge: 'Acknowledge shortages and continue',
    run: 'Deliveries', close: 'Close trip', closeConfirm: 'Return remaining stock to store and close trip', vehicleStock: 'Stock in vehicle',
    collected: 'Collected', addVehicle: 'Add vehicle', vehicleName: 'Vehicle name', vehicleNumber: 'Vehicle number',
    PLANNED: 'Planned', LOADED: 'Loaded', IN_PROGRESS: 'On the road', CLOSED: 'Closed', CANCELLED: 'Cancelled',
    summary: 'Trip summary', assigned: 'Orders', deliveredCount: 'Delivered', partialCount: 'Partial', undeliveredCount: 'Not delivered',
  },
  bill: {
    share: 'Share bill',
    title: 'Delivery bill', ordered: 'Ordered', delivered: 'Delivered', previousBalance: 'Previous balance', newBalance: 'New balance',
    paymentReceived: 'Payment received', finalize: 'Finalize delivery', finalized: 'Delivered ✓', changeRate: 'Change rate', newRate: 'New rate',
    notAvailable: 'Not available', refused: 'Refused', backorder: 'Deliver later', cancelRest: 'Cancel rest', PENDING: 'Pending',
    DELIVERED: 'Delivered', PARTIAL: 'Partial', NOT_DELIVERED: 'Not delivered',
  },
  payment: { record: 'Record payment', mode: 'Mode', CASH: 'Cash', UPI: 'UPI', BANK: 'Bank', CHEQUE: 'Cheque', OTHER: 'Other', reference: 'Reference no.', pending: 'Pending payments' },
  purchase: { draft: 'Draft', partial: 'Partly received', receiveAll: 'All goods received', receiveEntered: 'Receive entered quantities', receivedSoFar: 'received', pay_PAID: 'Paid', pay_PARTIAL: 'Part paid', pay_UNPAID: 'Unpaid', new: 'New purchase', supplier: 'Supplier', invoice: 'Invoice no.', addSupplier: 'Add supplier', saveDraft: 'Save draft (no stock change)', received: 'Goods received', paidNow: 'Paid now' },
  more: {
    suppliers: 'Suppliers', cash: 'Cash collection',
    title: 'More', team: 'Team', addEmployee: 'Add employee', role: 'Role', sync: 'Sync & backup', language: 'Language', logout: 'Log out',
    logoutPending: 'There are {{count}} changes not yet uploaded. Logging out will lose them. Connect to internet first.',
    purchases: 'Purchases', retailSales: 'Retail sales', reports: 'Reports', backupNow: 'Back up now', business: 'Business', onlineOnly: 'Needs internet',
    roles: { OWNER: 'Owner', MANAGER: 'Store manager', SALES_REP: 'Sales rep', DELIVERY: 'Delivery' },
  },
  reports: { title: 'Reports', sales: 'Sales by day', retail: 'Retail', wholesale: 'Wholesale', cash: 'Cash in', products: 'Product-wise', note: 'Includes data synced up to {{time}}. {{count}} changes from this phone not yet uploaded.' },
  blocked: { lockedTitle: 'Access locked', offlineTitle: 'Please connect to the internet', offlineBody: 'This phone has not connected for more than {{days}} days. Connect to the internet and tap “Check again” to continue.', dataSafe: 'Your data is safe on this phone.', checkAgain: 'Check again' },
  time: { justNow: 'just now', minAgo: '{{count}} min ago', hrAgo: '{{count}} h ago', dayAgo: '{{count}} days ago' },
  production: { title: 'Production', batches: 'Recent batches', recipes: 'Recipes', newBatch: 'New production batch', newRecipe: 'New recipe', recipe: 'Recipe', output: 'Product made', outputQty: 'Quantity made by this recipe', planned: 'Planned', actual: 'Actual output', wastage: 'Wastage', rawUsed: 'Raw materials used', rawHint: 'Filled from the recipe. Tap to change to what was really used.', addRaw: 'Add raw material', ingredients: 'Ingredients', batchNo: 'Batch no.', cost: 'cost', save: 'Save production' },
  settings: { security: 'Security', lockApp: 'Lock app with PIN', lockAppHint: 'Ask for the PIN or password every time the app opens.', backup: 'Backup', backupHint: 'Saves all your business data as one file. Choose Google Drive in the next screen.', backupDrive: 'Back up to Google Drive', app: 'App', version: 'Version {{version}}', checkUpdate: 'Check for updates', upToDate: 'You have the latest version' },
  update: { title: 'Update available', body: 'Version {{version}} is ready ({{mb}} MB).', downloading: 'Downloading… {{pct}}%', hint: 'If your phone asks, allow installing from this app, then tap Update.', now: 'Update now', later: 'Later' },
  errors: { generic: 'Something went wrong', permission: 'You do not have permission for this' },
};

type Dict = typeof en;

const mr: Dict = {
  appName: 'BSL Store',
  common: {
    category: 'प्रकार', billMode: 'बिल', charges: 'वाहतूक / इतर खर्च', scan: 'स्कॅन', allowCamera: 'कॅमेरा परवानगी द्या', cameraNeeded: 'बारकोड स्कॅनसाठी कॅमेरा परवानगी हवी.', activate: 'सुरू करा', deactivate: 'बंद करा', yesterday: 'काल', week: 'हा आठवडा', month: 'हा महिना', lastMonth: 'मागील महिना',
    save: 'जतन करा', cancel: 'रद्द', next: 'पुढे', back: 'मागे', search: 'शोधा', add: 'जोडा', done: 'झाले', confirm: 'खात्री करा',
    total: 'एकूण', qty: 'नग', rate: 'दर', amount: 'रक्कम', reason: 'कारण', notes: 'टीप', optional: 'ऐच्छिक',
    savedOnPhone: 'फोनवर जतन झाले ✓', loading: 'लोड होत आहे…', none: 'अजून काही नाही', phone: 'फोन', name: 'नाव',
    remove: 'काढा', edit: 'बदला', yes: 'होय', no: 'नाही', all: 'सर्व', today: 'आज', retry: 'पुन्हा प्रयत्न करा',
  },
  sync: {
    synced: 'सिंक झाले', syncing: 'सिंक होत आहे…', offline: 'ऑफलाइन', pending: '{{count}} बदल इंटरनेटची वाट पाहत आहेत',
    failed: 'सिंक अयशस्वी · पुन्हा प्रयत्न', attention: 'लक्ष द्या ({{count}})', lastSynced: 'शेवटचे सिंक {{time}}', never: 'अजून सिंक नाही',
    syncNow: 'आत्ता सिंक करा', details: 'तपशील', relogin: 'सिंकसाठी पुन्हा लॉगिन करा', stale: 'स्टॉक {{time}} अपडेट झाला. इतरांची विक्री अजून मोजली नसेल.',
    problems: 'सिंक अडचणी', conflicts: 'तपासायचे बदल', keepTheirs: 'जतन केलेले ठेवा', useMine: 'हे वापरा',
  },
  welcome: { title: 'स्वागत', chooseLanguage: 'भाषा निवडा', register: 'माझा व्यवसाय नोंदवा', employee: 'मी कर्मचारी आहे', ownerLogin: 'मालक लॉगिन' },
  auth: {
    businessName: 'व्यवसायाचे नाव', yourName: 'तुमचे नाव', password: 'पासवर्ड', category: 'व्यवसाय प्रकार', city: 'शहर / गाव',
    businessCode: 'व्यवसाय कोड', pin: '६ अंकी पिन', login: 'लॉगिन', register: 'व्यवसाय तयार करा', unlock: 'उघडा',
    enterPin: 'तुमचा पिन टाका', enterPassword: 'तुमचा पासवर्ड टाका', wrong: 'चुकीचा पिन किंवा पासवर्ड', firstTimeOnline: 'पहिल्या लॉगिनला इंटरनेट हवे.',
    downloading: 'व्यवसायाची माहिती डाउनलोड होत आहे…', codeShare: 'कर्मचाऱ्यांना लॉगिनसाठी हा कोड द्या.',
  },
  categories: { SPICES: 'मसाले', GROCERY: 'किराणा', DRY_FRUITS: 'सुका मेवा', DISTRIBUTOR: 'वितरक', GENERAL: 'जनरल स्टोअर', MANUFACTURER: 'उत्पादक', OTHER: 'इतर' },
  tabs: { home: 'मुख्य', stock: 'स्टॉक', orders: 'ऑर्डर', delivery: 'डिलिव्हरी', retailers: 'दुकानदार', more: 'सेटिंग्ज' },
  home: {
    quick: 'झटपट कामे', newSale: 'नवीन विक्री', newOrder: 'नवीन ऑर्डर', addPurchase: 'खरेदी जोडा', updateStock: 'स्टॉक बदला',
    createDelivery: 'डिलिव्हरी तयार करा', pendingPayments: 'बाकी पैसे', todayRetail: 'आजची किरकोळ विक्री', todayWholesale: 'घाऊक डिलिव्हरी',
    todayCash: 'जमा रोख', attention: 'लक्ष द्या', lowStock: 'कमी स्टॉक', outOfStock: 'स्टॉक संपला', negativeStock: 'उणे स्टॉक',
    toPrepare: 'तयार करायच्या ऑर्डर', ready: 'डिलिव्हरीसाठी तयार', tripsActive: 'चालू फेऱ्या', outstanding: 'दुकानदारांकडून येणे',
    myOrdersToday: 'माझ्या आजच्या ऑर्डर', myTrips: 'आजच्या फेऱ्या', hello: 'नमस्कार, {{name}}',
  },
  stock: {
    available: 'उपलब्ध', onHand: 'दुकानात', reserved: 'राखीव', low: 'कमी', out: 'संपला', negative: 'उणे', addProduct: 'माल जोडा',
    history: 'इतिहास', adjust: 'स्टॉक दुरुस्त करा', damaged: 'खराब माल', counted: 'मोजलेला स्टॉक', byLocation: 'ठिकाणानुसार स्टॉक',
    purchased: 'खरेदी', sold: 'विक्री', delivered: 'डिलिव्हरी', returned: 'परत', value: 'स्टॉक किंमत', reasonRequired: 'कारण आवश्यक',
  },
  product: {
    editPrices: 'दर बदला',
    name: 'मालाचे नाव', localName: 'मराठी नाव', source: 'स्रोत', IN_HOUSE: 'आमचे उत्पादन', EXTERNAL: 'ब्रँड / पुरवठादार', LOCAL_THIRD_PARTY: 'स्थानिक माल',
    baseUnit: 'विक्री कशी', g: 'वजन (किलो / ग्रॅम)', ml: 'मोजमाप (लिटर / मिली)', pcs: 'नग / पाकीट', variant: 'आकार', retailPrice: 'किरकोळ दर',
    wholesalePrice: 'घाऊक दर', purchasePrice: 'खरेदी दर', perUnit: 'प्रति {{unit}}', minStock: 'कमी स्टॉक सूचना', openingStock: 'सुरुवातीचा स्टॉक',
    barcode: 'बारकोड', addVariant: 'आणखी आकार जोडा', brand: 'ब्रँड',
  },
  retail: { reverse: 'ही विक्री रद्द करा', reversed: 'रद्द केली', title: 'झटपट किरकोळ विक्री', frequent: 'जास्त विकले जाणारे', saveStockOut: 'विक्री जतन करा ({{count}})', reduced: '{{count}} मालांचा स्टॉक कमी झाला', empty: 'माल जोडण्यासाठी त्यावर टॅप करा' },
  retailer: { title: 'दुकानदार', add: 'दुकानदार जोडा', shopName: 'दुकानाचे नाव', owner: 'मालक', village: 'गाव / भाग', address: 'पत्ता', balance: 'बाकी', openingBalance: 'सुरुवातीची बाकी', ledger: 'खाते', orders: 'ऑर्डर', addVillage: 'गाव जोडा', newVillage: 'नवीन गावाचे नाव', call: 'फोन करा' },
  order: {
    new: 'नवीन ऑर्डर', pickRetailer: 'दुकानदार निवडा', addProducts: 'माल जोडा', review: 'तपासा', saveOrder: 'ऑर्डर जतन करा', saved: 'ऑर्डर फोनवर जतन झाली',
    lastOrder: 'मागील ऑर्डर', repeat: 'मागील ऑर्डर पुन्हा', status: 'स्थिती', timeline: 'इतिहास', cancel: 'ऑर्डर रद्द करा', cancelReason: 'रद्द का?',
    lockedOnTrip: 'ही ऑर्डर डिलिव्हरी फेरीवर आहे. बदल डिलिव्हरी बिलावर करा.', markPrepared: 'तयार म्हणून नोंदवा',
    DRAFT: 'कच्ची', CONFIRMED: 'पक्की', PENDING_PREPARATION: 'तयार करायची', READY_FOR_DELIVERY: 'तयार', ASSIGNED_TO_DELIVERY: 'फेरीवर',
    PARTIALLY_DELIVERED: 'अर्धवट पोहोचली', DELIVERED: 'पोहोचली', CANCELLED: 'रद्द', notSynced: 'अजून सिंक नाही',
  },
  trip: {
    returned: 'दुकानात परत', returnHint: 'गाडीत उरलेल्यापेक्षा कमी माल परत आला असेल तर त्यावर टॅप करा.',
    new: 'नवीन डिलिव्हरी फेरी', date: 'तारीख', vehicle: 'गाडी', driver: 'चालक', villages: 'गावे', orders: 'ऑर्डर', create: 'फेरी तयार करा',
    required: 'लागणारा माल', loading: 'लोडिंग यादी', inStore: 'दुकानात', loaded: 'लोड केले', remaining: 'बाकी', required_short: 'लागणार',
    markAll: 'सर्व लोड झाले', unavailable: 'उपलब्ध नाही', confirmLoading: 'लोडिंग पक्के करा', shortages: 'कमतरता', acknowledge: 'कमतरता मान्य करून पुढे जा',
    run: 'डिलिव्हरी', close: 'फेरी बंद करा', closeConfirm: 'उरलेला माल दुकानात परत करून फेरी बंद करा', vehicleStock: 'गाडीतील माल',
    collected: 'जमा', addVehicle: 'गाडी जोडा', vehicleName: 'गाडीचे नाव', vehicleNumber: 'गाडी नंबर',
    PLANNED: 'नियोजित', LOADED: 'लोड झाली', IN_PROGRESS: 'रस्त्यावर', CLOSED: 'बंद', CANCELLED: 'रद्द',
    summary: 'फेरी सारांश', assigned: 'ऑर्डर', deliveredCount: 'पोहोचल्या', partialCount: 'अर्धवट', undeliveredCount: 'पोहोचल्या नाहीत',
  },
  bill: {
    share: 'बिल पाठवा',
    title: 'डिलिव्हरी बिल', ordered: 'मागणी', delivered: 'दिले', previousBalance: 'मागील बाकी', newBalance: 'नवीन बाकी',
    paymentReceived: 'मिळालेले पैसे', finalize: 'डिलिव्हरी पूर्ण करा', finalized: 'पोहोचले ✓', changeRate: 'दर बदला', newRate: 'नवीन दर',
    notAvailable: 'उपलब्ध नाही', refused: 'नाकारले', backorder: 'नंतर द्या', cancelRest: 'उरलेले रद्द', PENDING: 'बाकी',
    DELIVERED: 'पोहोचले', PARTIAL: 'अर्धवट', NOT_DELIVERED: 'पोहोचले नाही',
  },
  payment: { record: 'पैसे नोंदवा', mode: 'प्रकार', CASH: 'रोख', UPI: 'UPI', BANK: 'बँक', CHEQUE: 'चेक', OTHER: 'इतर', reference: 'संदर्भ क्र.', pending: 'बाकी पैसे' },
  purchase: { draft: 'कच्ची', partial: 'अर्धवट आले', receiveAll: 'सर्व माल आला', receiveEntered: 'टाकलेला माल जमा करा', receivedSoFar: 'आले', pay_PAID: 'दिले', pay_PARTIAL: 'अर्धवट दिले', pay_UNPAID: 'बाकी', new: 'नवीन खरेदी', supplier: 'पुरवठादार', invoice: 'बिल क्र.', addSupplier: 'पुरवठादार जोडा', saveDraft: 'कच्ची जतन (स्टॉक बदल नाही)', received: 'माल मिळाला', paidNow: 'आत्ता दिलेले' },
  more: {
    suppliers: 'पुरवठादार', cash: 'रोख जमा',
    title: 'अधिक', team: 'कर्मचारी', addEmployee: 'कर्मचारी जोडा', role: 'भूमिका', sync: 'सिंक व बॅकअप', language: 'भाषा', logout: 'लॉग आउट',
    logoutPending: '{{count}} बदल अजून अपलोड झाले नाहीत. लॉग आउट केल्यास ते जातील. आधी इंटरनेट जोडा.',
    purchases: 'खरेदी', retailSales: 'किरकोळ विक्री', reports: 'अहवाल', backupNow: 'आत्ता बॅकअप', business: 'व्यवसाय', onlineOnly: 'इंटरनेट हवे',
    roles: { OWNER: 'मालक', MANAGER: 'व्यवस्थापक', SALES_REP: 'विक्री प्रतिनिधी', DELIVERY: 'डिलिव्हरी' },
  },
  reports: { title: 'अहवाल', sales: 'दिवसनिहाय विक्री', retail: 'किरकोळ', wholesale: 'घाऊक', cash: 'जमा', products: 'मालनिहाय', note: '{{time}} पर्यंत सिंक झालेली माहिती. या फोनवरील {{count}} बदल अजून अपलोड नाहीत.' },
  blocked: { lockedTitle: 'वापर बंद केला आहे', offlineTitle: 'कृपया इंटरनेट जोडा', offlineBody: 'हा फोन {{days}} दिवसांपेक्षा जास्त जोडलेला नाही. इंटरनेट जोडा आणि “पुन्हा तपासा” दाबा.', dataSafe: 'तुमची माहिती या फोनवर सुरक्षित आहे.', checkAgain: 'पुन्हा तपासा' },
  time: { justNow: 'आत्ताच', minAgo: '{{count}} मिनिटांपूर्वी', hrAgo: '{{count}} तासांपूर्वी', dayAgo: '{{count}} दिवसांपूर्वी' },
  production: { title: 'उत्पादन', batches: 'अलीकडील बॅच', recipes: 'कृती', newBatch: 'नवीन उत्पादन बॅच', newRecipe: 'नवीन कृती', recipe: 'कृती', output: 'तयार माल', outputQty: 'या कृतीने किती तयार होते', planned: 'नियोजित', actual: 'प्रत्यक्ष तयार', wastage: 'वाया', rawUsed: 'वापरलेला कच्चा माल', rawHint: 'कृतीतून भरले आहे. प्रत्यक्ष वापरानुसार बदलण्यासाठी टॅप करा.', addRaw: 'कच्चा माल जोडा', ingredients: 'साहित्य', batchNo: 'बॅच क्र.', cost: 'खर्च', save: 'उत्पादन जतन करा' },
  settings: { security: 'सुरक्षा', lockApp: 'पिनने ॲप लॉक करा', lockAppHint: 'ॲप उघडताना प्रत्येक वेळी पिन किंवा पासवर्ड विचारा.', backup: 'बॅकअप', backupHint: 'तुमची सर्व माहिती एका फाईलमध्ये जतन होते. पुढील स्क्रीनवर Google Drive निवडा.', backupDrive: 'Google Drive वर बॅकअप', app: 'ॲप', version: 'आवृत्ती {{version}}', checkUpdate: 'अपडेट तपासा', upToDate: 'तुमच्याकडे नवीनतम आवृत्ती आहे' },
  update: { title: 'अपडेट उपलब्ध', body: 'आवृत्ती {{version}} तयार आहे ({{mb}} MB).', downloading: 'डाउनलोड होत आहे… {{pct}}%', hint: 'फोनने विचारल्यास या ॲपमधून इन्स्टॉलला परवानगी द्या, मग Update दाबा.', now: 'आत्ता अपडेट करा', later: 'नंतर' },
  errors: { generic: 'काहीतरी चुकले', permission: 'तुम्हाला याची परवानगी नाही' },
};

const hi: Dict = {
  appName: 'BSL Store',
  common: {
    category: 'श्रेणी', billMode: 'बिल', charges: 'ढुलाई / अन्य खर्च', scan: 'स्कैन', allowCamera: 'कैमरा अनुमति दें', cameraNeeded: 'बारकोड स्कैन के लिए कैमरा अनुमति चाहिए।', activate: 'चालू करें', deactivate: 'बंद करें', yesterday: 'कल', week: 'इस हफ्ते', month: 'इस महीने', lastMonth: 'पिछले महीने',
    save: 'सेव करें', cancel: 'रद्द', next: 'आगे', back: 'पीछे', search: 'खोजें', add: 'जोड़ें', done: 'हो गया', confirm: 'पुष्टि करें',
    total: 'कुल', qty: 'मात्रा', rate: 'दर', amount: 'रकम', reason: 'कारण', notes: 'नोट', optional: 'वैकल्पिक',
    savedOnPhone: 'फोन पर सेव हुआ ✓', loading: 'लोड हो रहा है…', none: 'अभी कुछ नहीं', phone: 'फोन', name: 'नाम',
    remove: 'हटाएँ', edit: 'बदलें', yes: 'हाँ', no: 'नहीं', all: 'सभी', today: 'आज', retry: 'फिर कोशिश करें',
  },
  sync: {
    synced: 'सिंक हुआ', syncing: 'सिंक हो रहा है…', offline: 'ऑफलाइन', pending: '{{count}} बदलाव इंटरनेट का इंतज़ार कर रहे हैं',
    failed: 'सिंक विफल · फिर कोशिश', attention: 'ध्यान दें ({{count}})', lastSynced: 'आखिरी सिंक {{time}}', never: 'अभी सिंक नहीं',
    syncNow: 'अभी सिंक करें', details: 'विवरण', relogin: 'सिंक के लिए फिर लॉगिन करें', stale: 'स्टॉक {{time}} अपडेट हुआ। दूसरों की बिक्री शायद अभी नहीं गिनी गई।',
    problems: 'सिंक समस्याएँ', conflicts: 'जाँचने वाले बदलाव', keepTheirs: 'सेव वाला रखें', useMine: 'यह इस्तेमाल करें',
  },
  welcome: { title: 'स्वागत है', chooseLanguage: 'भाषा चुनें', register: 'मेरा व्यवसाय रजिस्टर करें', employee: 'मैं कर्मचारी हूँ', ownerLogin: 'मालिक लॉगिन' },
  auth: {
    businessName: 'व्यवसाय का नाम', yourName: 'आपका नाम', password: 'पासवर्ड', category: 'व्यवसाय प्रकार', city: 'शहर / गाँव',
    businessCode: 'व्यवसाय कोड', pin: '6 अंकों का पिन', login: 'लॉगिन', register: 'व्यवसाय बनाएँ', unlock: 'खोलें',
    enterPin: 'अपना पिन डालें', enterPassword: 'अपना पासवर्ड डालें', wrong: 'गलत पिन या पासवर्ड', firstTimeOnline: 'पहली बार लॉगिन के लिए इंटरनेट चाहिए।',
    downloading: 'व्यवसाय की जानकारी डाउनलोड हो रही है…', codeShare: 'कर्मचारियों को लॉगिन के लिए यह कोड दें।',
  },
  categories: { SPICES: 'मसाले', GROCERY: 'किराना', DRY_FRUITS: 'सूखे मेवे', DISTRIBUTOR: 'वितरक', GENERAL: 'जनरल स्टोर', MANUFACTURER: 'निर्माता', OTHER: 'अन्य' },
  tabs: { home: 'होम', stock: 'स्टॉक', orders: 'ऑर्डर', delivery: 'डिलीवरी', retailers: 'दुकानदार', more: 'सेटिंग्स' },
  home: {
    quick: 'जल्दी के काम', newSale: 'नई बिक्री', newOrder: 'नया ऑर्डर', addPurchase: 'खरीद जोड़ें', updateStock: 'स्टॉक बदलें',
    createDelivery: 'डिलीवरी बनाएँ', pendingPayments: 'बकाया भुगतान', todayRetail: 'आज की खुदरा बिक्री', todayWholesale: 'थोक डिलीवरी',
    todayCash: 'जमा नकद', attention: 'ध्यान दें', lowStock: 'कम स्टॉक', outOfStock: 'स्टॉक खत्म', negativeStock: 'माइनस स्टॉक',
    toPrepare: 'तैयार करने वाले ऑर्डर', ready: 'डिलीवरी के लिए तैयार', tripsActive: 'चालू ट्रिप', outstanding: 'दुकानदारों से बकाया',
    myOrdersToday: 'मेरे आज के ऑर्डर', myTrips: 'आज की ट्रिप', hello: 'नमस्ते, {{name}}',
  },
  stock: {
    available: 'उपलब्ध', onHand: 'दुकान में', reserved: 'आरक्षित', low: 'कम', out: 'खत्म', negative: 'माइनस', addProduct: 'माल जोड़ें',
    history: 'इतिहास', adjust: 'स्टॉक सुधारें', damaged: 'खराब माल', counted: 'गिना हुआ स्टॉक', byLocation: 'जगह के अनुसार स्टॉक',
    purchased: 'खरीद', sold: 'बिक्री', delivered: 'डिलीवरी', returned: 'वापसी', value: 'स्टॉक मूल्य', reasonRequired: 'कारण ज़रूरी है',
  },
  product: {
    editPrices: 'दर बदलें',
    name: 'माल का नाम', localName: 'मराठी नाम', source: 'स्रोत', IN_HOUSE: 'हमारा उत्पादन', EXTERNAL: 'ब्रांड / सप्लायर', LOCAL_THIRD_PARTY: 'स्थानीय माल',
    baseUnit: 'कैसे बिकता है', g: 'वज़न (किलो / ग्राम)', ml: 'मात्रा (लीटर / मिली)', pcs: 'नग / पैकेट', variant: 'साइज़', retailPrice: 'खुदरा दर',
    wholesalePrice: 'थोक दर', purchasePrice: 'खरीद दर', perUnit: 'प्रति {{unit}}', minStock: 'कम स्टॉक चेतावनी', openingStock: 'शुरुआती स्टॉक',
    barcode: 'बारकोड', addVariant: 'और साइज़ जोड़ें', brand: 'ब्रांड',
  },
  retail: { reverse: 'यह बिक्री उलटें', reversed: 'उलटी गई', title: 'जल्दी खुदरा बिक्री', frequent: 'ज़्यादा बिकने वाले', saveStockOut: 'बिक्री सेव करें ({{count}})', reduced: '{{count}} माल का स्टॉक घटा', empty: 'माल जोड़ने के लिए उस पर टैप करें' },
  retailer: { title: 'दुकानदार', add: 'दुकानदार जोड़ें', shopName: 'दुकान का नाम', owner: 'मालिक', village: 'गाँव / इलाका', address: 'पता', balance: 'बकाया', openingBalance: 'शुरुआती बकाया', ledger: 'खाता', orders: 'ऑर्डर', addVillage: 'गाँव जोड़ें', newVillage: 'नए गाँव का नाम', call: 'कॉल करें' },
  order: {
    new: 'नया ऑर्डर', pickRetailer: 'दुकानदार चुनें', addProducts: 'माल जोड़ें', review: 'जाँचें', saveOrder: 'ऑर्डर सेव करें', saved: 'ऑर्डर फोन पर सेव हुआ',
    lastOrder: 'पिछला ऑर्डर', repeat: 'पिछला ऑर्डर दोहराएँ', status: 'स्थिति', timeline: 'इतिहास', cancel: 'ऑर्डर रद्द करें', cancelReason: 'रद्द क्यों?',
    lockedOnTrip: 'यह ऑर्डर डिलीवरी ट्रिप पर है। बदलाव डिलीवरी बिल पर करें।', markPrepared: 'तैयार मार्क करें',
    DRAFT: 'ड्राफ्ट', CONFIRMED: 'पक्का', PENDING_PREPARATION: 'तैयार करना है', READY_FOR_DELIVERY: 'तैयार', ASSIGNED_TO_DELIVERY: 'ट्रिप पर',
    PARTIALLY_DELIVERED: 'आंशिक डिलीवरी', DELIVERED: 'डिलीवर हुआ', CANCELLED: 'रद्द', notSynced: 'अभी सिंक नहीं',
  },
  trip: {
    returned: 'दुकान में वापस', returnHint: 'गाड़ी में बचे से कम माल वापस आया हो तो उस पर टैप करें।',
    new: 'नई डिलीवरी ट्रिप', date: 'तारीख', vehicle: 'गाड़ी', driver: 'ड्राइवर', villages: 'गाँव', orders: 'ऑर्डर', create: 'ट्रिप बनाएँ',
    required: 'ज़रूरी माल', loading: 'लोडिंग सूची', inStore: 'दुकान में', loaded: 'लोड हुआ', remaining: 'बाकी', required_short: 'ज़रूरी',
    markAll: 'सब लोड हुआ', unavailable: 'उपलब्ध नहीं', confirmLoading: 'लोडिंग पक्की करें', shortages: 'कमी', acknowledge: 'कमी मानकर आगे बढ़ें',
    run: 'डिलीवरी', close: 'ट्रिप बंद करें', closeConfirm: 'बचा माल दुकान में लौटाकर ट्रिप बंद करें', vehicleStock: 'गाड़ी में माल',
    collected: 'जमा', addVehicle: 'गाड़ी जोड़ें', vehicleName: 'गाड़ी का नाम', vehicleNumber: 'गाड़ी नंबर',
    PLANNED: 'योजना', LOADED: 'लोड हुई', IN_PROGRESS: 'रास्ते में', CLOSED: 'बंद', CANCELLED: 'रद्द',
    summary: 'ट्रिप सारांश', assigned: 'ऑर्डर', deliveredCount: 'डिलीवर', partialCount: 'आंशिक', undeliveredCount: 'डिलीवर नहीं',
  },
  bill: {
    share: 'बिल भेजें',
    title: 'डिलीवरी बिल', ordered: 'ऑर्डर', delivered: 'दिया', previousBalance: 'पिछला बकाया', newBalance: 'नया बकाया',
    paymentReceived: 'मिला भुगतान', finalize: 'डिलीवरी पूरी करें', finalized: 'डिलीवर ✓', changeRate: 'दर बदलें', newRate: 'नई दर',
    notAvailable: 'उपलब्ध नहीं', refused: 'मना किया', backorder: 'बाद में दें', cancelRest: 'बाकी रद्द', PENDING: 'बाकी',
    DELIVERED: 'डिलीवर', PARTIAL: 'आंशिक', NOT_DELIVERED: 'डिलीवर नहीं',
  },
  payment: { record: 'भुगतान दर्ज करें', mode: 'तरीका', CASH: 'नकद', UPI: 'UPI', BANK: 'बैंक', CHEQUE: 'चेक', OTHER: 'अन्य', reference: 'संदर्भ नं.', pending: 'बकाया भुगतान' },
  purchase: { draft: 'ड्राफ्ट', partial: 'आंशिक आया', receiveAll: 'सारा माल आया', receiveEntered: 'डाली मात्रा जमा करें', receivedSoFar: 'आया', pay_PAID: 'भुगतान हुआ', pay_PARTIAL: 'आंशिक भुगतान', pay_UNPAID: 'बकाया', new: 'नई खरीद', supplier: 'सप्लायर', invoice: 'बिल नं.', addSupplier: 'सप्लायर जोड़ें', saveDraft: 'ड्राफ्ट सेव (स्टॉक नहीं बदलेगा)', received: 'माल मिला', paidNow: 'अभी दिया' },
  more: {
    suppliers: 'सप्लायर', cash: 'नकद जमा',
    title: 'और', team: 'कर्मचारी', addEmployee: 'कर्मचारी जोड़ें', role: 'भूमिका', sync: 'सिंक और बैकअप', language: 'भाषा', logout: 'लॉग आउट',
    logoutPending: '{{count}} बदलाव अभी अपलोड नहीं हुए। लॉग आउट करने पर वे खो जाएँगे। पहले इंटरनेट जोड़ें।',
    purchases: 'खरीद', retailSales: 'खुदरा बिक्री', reports: 'रिपोर्ट', backupNow: 'अभी बैकअप', business: 'व्यवसाय', onlineOnly: 'इंटरनेट चाहिए',
    roles: { OWNER: 'मालिक', MANAGER: 'मैनेजर', SALES_REP: 'सेल्स प्रतिनिधि', DELIVERY: 'डिलीवरी' },
  },
  reports: { title: 'रिपोर्ट', sales: 'दिन के अनुसार बिक्री', retail: 'खुदरा', wholesale: 'थोक', cash: 'जमा', products: 'माल के अनुसार', note: '{{time}} तक सिंक डेटा शामिल। इस फोन के {{count}} बदलाव अभी अपलोड नहीं हुए।' },
  blocked: { lockedTitle: 'उपयोग बंद किया गया है', offlineTitle: 'कृपया इंटरनेट जोड़ें', offlineBody: 'यह फोन {{days}} दिनों से ज़्यादा समय से नहीं जुड़ा है। इंटरनेट जोड़ें और “फिर जाँचें” दबाएँ।', dataSafe: 'आपका डेटा इस फोन पर सुरक्षित है।', checkAgain: 'फिर जाँचें' },
  time: { justNow: 'अभी', minAgo: '{{count}} मिनट पहले', hrAgo: '{{count}} घंटे पहले', dayAgo: '{{count}} दिन पहले' },
  production: { title: 'उत्पादन', batches: 'हाल के बैच', recipes: 'विधि', newBatch: 'नया उत्पादन बैच', newRecipe: 'नई विधि', recipe: 'विधि', output: 'तैयार माल', outputQty: 'इस विधि से कितना बनता है', planned: 'योजना', actual: 'वास्तविक उत्पादन', wastage: 'बर्बादी', rawUsed: 'इस्तेमाल हुआ कच्चा माल', rawHint: 'विधि से भरा गया है। असल इस्तेमाल के अनुसार बदलने के लिए टैप करें।', addRaw: 'कच्चा माल जोड़ें', ingredients: 'सामग्री', batchNo: 'बैच नं.', cost: 'लागत', save: 'उत्पादन सेव करें' },
  settings: { security: 'सुरक्षा', lockApp: 'पिन से ऐप लॉक करें', lockAppHint: 'ऐप खोलते समय हर बार पिन या पासवर्ड पूछें।', backup: 'बैकअप', backupHint: 'आपका सारा डेटा एक फाइल में सेव होता है। अगली स्क्रीन में Google Drive चुनें।', backupDrive: 'Google Drive पर बैकअप', app: 'ऐप', version: 'वर्ज़न {{version}}', checkUpdate: 'अपडेट जाँचें', upToDate: 'आपके पास नया वर्ज़न है' },
  update: { title: 'अपडेट उपलब्ध', body: 'वर्ज़न {{version}} तैयार है ({{mb}} MB).', downloading: 'डाउनलोड हो रहा है… {{pct}}%', hint: 'फोन पूछे तो इस ऐप से इंस्टॉल की अनुमति दें, फिर Update दबाएँ।', now: 'अभी अपडेट करें', later: 'बाद में' },
  errors: { generic: 'कुछ गलत हुआ', permission: 'आपको इसकी अनुमति नहीं है' },
};

export const LANGUAGES = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'en', label: 'English' },
] as const;

const LANG_KEY = 'mm.lang';

export async function initI18n() {
  const saved = await kv.get(LANG_KEY);
  const device = getLocales()[0]?.languageCode ?? 'en';
  const lng = saved ?? (['mr', 'hi'].includes(device) ? device : 'mr');
  await i18n.use(initReactI18next).init({
    resources: { en: { translation: en }, mr: { translation: mr }, hi: { translation: hi } },
    lng,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return { hasChosen: !!saved };
}

export async function setLanguage(code: string) {
  await kv.set(LANG_KEY, code);
  await i18n.changeLanguage(code);
}

export default i18n;
