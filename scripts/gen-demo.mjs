#!/usr/bin/env node

/**
 * scripts/gen-demo.mjs — Generate synthetic demo documents
 *
 * Creates sample household documents (ID card, insurance page, medication list)
 * all marked as SAMPLE for demonstration purposes.
 *
 * Generates simple SVG and text documents (no external canvas dependency).
 */

/**
 * Create a simple SVG ID card image (marked SAMPLE)
 */
function genIdCard() {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg">
  <rect width="640" height="400" fill="#f5f5dc"/>
  <rect x="10" y="10" width="620" height="380" fill="none" stroke="#333" stroke-width="3"/>
  <text x="320" y="50" font-size="32" font-weight="bold" text-anchor="middle" fill="#333">Sample Family Member ID</text>
  <text x="320" y="220" font-size="60" font-weight="bold" text-anchor="middle" fill="#333" opacity="0.15">SAMPLE</text>
  
  <text x="50" y="100" font-size="14" fill="#333">Name: Alice Sample</text>
  <text x="50" y="130" font-size="14" fill="#333">Date of Birth: 01/15/1980</text>
  <text x="50" y="160" font-size="14" fill="#333">ID Number: 123-45-6789</text>
  <text x="50" y="190" font-size="14" fill="#333">Issued: 01/01/2024</text>
  <text x="50" y="220" font-size="14" fill="#333">Expires: 01/01/2034</text>
  <text x="50" y="250" font-size="14" fill="#333">Address: 123 Sample Lane, Example City, ST 12345</text>
  
  <rect x="450" y="120" width="120" height="150" fill="#ddd" stroke="#999" stroke-width="2"/>
  <text x="510" y="200" font-size="12" text-anchor="middle" fill="#999">Photo</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

/**
 * Create a simple SVG insurance document (marked SAMPLE)
 */
function genInsurancePage() {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg viewBox="0 0 640 800" xmlns="http://www.w3.org/2000/svg">
  <rect width="640" height="800" fill="#fff"/>
  <rect width="640" height="60" fill="#003366"/>
  <text x="20" y="40" font-size="24" font-weight="bold" fill="#fff">Insurance Policy Summary</text>
  
  <text x="320" y="400" font-size="100" font-weight="bold" text-anchor="middle" fill="#333" opacity="0.1">SAMPLE</text>
  
  <text x="40" y="100" font-size="14" fill="#333">Policy Holder: Sample Family</text>
  <text x="40" y="130" font-size="14" fill="#333">Policy Number: POL-1234567890</text>
  <text x="40" y="160" font-size="14" fill="#333">Coverage Type: Homeowners &amp; Auto</text>
  <text x="40" y="190" font-size="14" fill="#333">Provider: Example Insurance Co.</text>
  <text x="40" y="220" font-size="14" fill="#333">Effective Date: 01/01/2024</text>
  <text x="40" y="250" font-size="14" fill="#333">Renewal Date: 01/01/2025</text>
  
  <text x="40" y="300" font-size="14" font-weight="bold" fill="#333">Coverage Details:</text>
  <text x="60" y="330" font-size="14" fill="#333">• Home: $350,000 replacement value</text>
  <text x="60" y="360" font-size="14" fill="#333">• Contents: $100,000</text>
  <text x="60" y="390" font-size="14" fill="#333">• Liability: $300,000</text>
  <text x="60" y="420" font-size="14" fill="#333">• Auto: Comprehensive &amp; Collision</text>
  
  <text x="40" y="470" font-size="14" fill="#333">Annual Premium: $1,850</text>
  <text x="40" y="500" font-size="14" fill="#333">Next Payment Due: 01/15/2025</text>
  <text x="40" y="530" font-size="14" fill="#333">Emergency Contact: 1-800-EXAMPLE</text>
  <text x="40" y="560" font-size="14" fill="#333">Agent: John Example, (555) 123-4567</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

/**
 * Build demo items array
 */
export async function buildDemoItems() {
  const items = [
    {
      id: 'sample-id',
      name: 'Sample_ID_Card.svg',
      type: 'image/svg+xml',
      category: 'Household identification',
      data: genIdCard(),
    },
    {
      id: 'sample-insurance',
      name: 'Sample_Insurance_Policy.svg',
      type: 'image/svg+xml',
      category: 'Financial and legal',
      data: genInsurancePage(),
    },
    {
      id: 'sample-meds',
      name: 'Sample_Medications.txt',
      type: 'text/plain',
      category: 'Medical',
      data: new TextEncoder().encode(`SAMPLE FAMILY MEDICATIONS & ALLERGIES

Alice Sample:
  Current Medications:
    - Lisinopril 10mg, taken once daily
    - Atorvastatin 20mg, taken once daily
  Allergies:
    - PENICILLIN (causes severe rash)
    - Shellfish (severe reaction)
  Pharmacy: Example Pharmacy
    Phone: (555) 123-4567
  Primary Physician: Dr. Example
    Phone: (555) 234-5678
    Address: 123 Medical Plaza, Suite 100

Bob Sample:
  Current Medications:
    - Metformin 500mg, taken twice daily with meals
    - Omeprazole 20mg, taken once daily
  Allergies:
    - Sulfa drugs (causes hives)
  Pharmacy: Example Pharmacy
    Phone: (555) 123-4567
  Primary Physician: Dr. Example
    Phone: (555) 234-5678
    Address: 123 Medical Plaza, Suite 100

EMERGENCY CONTACTS:
  Primary Care: (555) 234-5678
  After Hours: (555) 234-5679
  Preferred Hospital: Example Medical Center
  Insurance Provider: 1-800-EXAMPLE

IMPORTANT: This is a SAMPLE document for demonstration purposes only.`),
    },
    {
      id: 'sample-plan',
      name: 'Sample_Emergency_Plan.txt',
      type: 'text/plain',
      category: 'Our addition',
      data: new TextEncoder().encode(`SAMPLE FAMILY EMERGENCY PLAN

MEETING LOCATIONS:
  Primary Meeting Place:
    - Town Hall Parking Lot
    - 123 Main Street, Example City
    - Meet at the flagpole
    
  Secondary Meeting Place (if primary unsafe):
    - Grandma's House
    - 456 Oak Avenue, Example City

OUT-OF-STATE CONTACT PERSON:
  - Cousin Jennifer
  - Denver, Colorado
  - Phone: (555) 999-8888
  - Use this person as a relay if local calls don't work

WHO PICKS UP WHOM FROM SCHOOL/WORK:
  - Alice picks up children from Example Elementary School
  - Bob picks up Alice from Example Hospital (her workplace)
  - If separated, everyone proceeds to Primary Meeting Location
  - Do NOT return home unless authorities say it's safe

EMERGENCY SUPPLIES LOCATION:
  - 72-hour go-bag: Hallway closet by front door
  - Important documents: Safe deposit box at Example Bank
  - Medications: Bathroom cabinet (see medication list)
  - First aid kit: Kitchen drawer under sink
  - Flashlights & batteries: Hall closet top shelf

UTILITY SHUTOFFS:
  - Gas main shutoff: Basement, left corner (gate valve)
  - Water main shutoff: Basement, right corner (gate valve)
  - Electrical panel: Basement near water heater

HOME DETAILS FOR AUTHORITIES:
  - 4 family members: Alice, Bob, two children ages 8 and 12
  - Pets: 1 dog (brown lab), 1 cat (orange tabby)
  - Neighbors with keys: The Johnsons (456 Elm St)
  - Persons with authority to access home: Example Bank (safe deposit box)

IMPORTANT: This is a SAMPLE document for demonstration purposes only.`),
    },
  ];

  return items;
}

// If run as script
if (import.meta.url === `file://${process.argv[1]}`) {
  const items = await buildDemoItems();
  
  // Export as JSON to stdout for demo builder
  console.log(JSON.stringify({
    familyName: 'Sample Family',
    items: items.map(it => ({
      ...it,
      data: it.data instanceof Uint8Array 
        ? Array.from(it.data)
        : (typeof it.data === 'string' ? it.data : Array.from(new TextEncoder().encode(it.data))),
    })),
  }, null, 2));
}

export { genIdCard, genInsurancePage };
