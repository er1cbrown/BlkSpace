import type { McatSectionId, McatTopic, McatResource, McatCard, McatQuestion } from "./types";
import openBank from "./open-bank.json";
import openCards from "./open-cards.json";

export interface McatSection {
  id: McatSectionId;
  short: string;
  name: string;
  blurb: string;
  color: string;
}

export const MCAT_SECTIONS: McatSection[] = [
  { id: "cp", short: "C/P", name: "Chemical & Physical Foundations", blurb: "Gen chem, physics, orgo, biochem in living systems.", color: "text-sky-400" },
  { id: "cars", short: "CARS", name: "Critical Analysis & Reasoning Skills", blurb: "Comprehension, reasoning within and beyond the text.", color: "text-amber-400" },
  { id: "bb", short: "B/B", name: "Biological & Biochemical Foundations", blurb: "Biology, biochem, orgo, gen chem in living systems.", color: "text-emerald-400" },
  { id: "ps", short: "P/S", name: "Psychological, Social & Biological Foundations", blurb: "Behavior, perception, culture, and health disparities.", color: "text-violet-400" },
];

const yt = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
const ka = (path = "") => `https://www.khanacademy.org/test-prep/mcat${path}`;

export const SECTION_RESOURCES: Record<McatSectionId, McatResource[]> = {
  cp: [
    { title: "Khan Academy MCAT C/P", url: ka("/chemical-processes"), note: "Official-aligned collection" },
    { title: "Organic Chemistry Tutor", url: "https://www.youtube.com/@TheOrganicChemistryTutor", note: "Physics, gen chem, orgo problems" },
    { title: "AK Lectures biochem/chem", url: "https://www.youtube.com/@AKLECTURES", note: "Deep concept walkthroughs" },
  ],
  cars: [
    { title: "Jack Westin Daily CARS", url: "https://jackwestin.com/resources/cars", note: "Free daily passage" },
    { title: "AAMC CARS overview", url: "https://students-residents.aamc.org/whats-mcat-exam/critical-analysis-and-reasoning-skills-section-overview", note: "Official skill categories" },
    { title: "Jack Westin channel", url: "https://www.youtube.com/@JackWestin", note: "CARS strategy" },
  ],
  bb: [
    { title: "Khan Academy MCAT B/B", url: ka("/biomolecules"), note: "Biomolecules, cells, systems" },
    { title: "AK Lectures biology", url: "https://www.youtube.com/@AKLECTURES", note: "Biochem & biology depth" },
    { title: "MileDown review (community)", url: yt("MileDown MCAT biology biochemistry review"), note: "High-yield sheets (verify content)" },
  ],
  ps: [
    { title: "Khan Academy MCAT P/S", url: ka("/behavior"), note: "Behavior & society" },
    { title: "CrashCourse Psychology", url: "https://www.youtube.com/playlist?list=PL8dPuuaLjXtOPRKzVLY0jJY-uHOH9KVU6", note: "Foundations" },
    { title: "300-page doc (community)", url: yt("MCAT psychology sociology 300 page doc review"), note: "High-yield (verify content)" },
  ],
};

export const MCAT_TOPICS: McatTopic[] = [
  { id: "cp-atomic", section: "cp", unit: "General Chemistry", name: "Atomic structure & periodic trends" },
  { id: "cp-bonding", section: "cp", unit: "General Chemistry", name: "Bonding & intermolecular forces" },
  { id: "cp-thermo", section: "cp", unit: "General Chemistry", name: "Thermochemistry & thermodynamics" },
  { id: "cp-kinetics", section: "cp", unit: "General Chemistry", name: "Kinetics & equilibrium" },
  { id: "cp-acidbase", section: "cp", unit: "General Chemistry", name: "Acids, bases & buffers" },
  { id: "cp-electro", section: "cp", unit: "General Chemistry", name: "Electrochemistry" },
  { id: "cp-kinematics", section: "cp", unit: "Physics", name: "Kinematics & forces" },
  { id: "cp-energy", section: "cp", unit: "Physics", name: "Work, energy & momentum" },
  { id: "cp-fluids", section: "cp", unit: "Physics", name: "Fluids & pressure" },
  { id: "cp-circuits", section: "cp", unit: "Physics", name: "Circuits & electrostatics" },
  { id: "cp-waves", section: "cp", unit: "Physics", name: "Waves, sound & optics" },
  { id: "cp-orgo", section: "cp", unit: "Organic Chemistry", name: "Functional groups & reactions" },
  { id: "cars-reason", section: "cars", unit: "CARS", name: "Foundations of Comprehension", recurring: true },
  { id: "cars-within", section: "cars", unit: "CARS", name: "Reasoning Within the Text", recurring: true },
  { id: "cars-beyond", section: "cars", unit: "CARS", name: "Reasoning Beyond the Text", recurring: true },
  { id: "bb-amino", section: "bb", unit: "Biochemistry", name: "Amino acids, proteins & enzymes" },
  { id: "bb-metabolism", section: "bb", unit: "Biochemistry", name: "Metabolism & bioenergetics" },
  { id: "bb-genetics", section: "bb", unit: "Biology", name: "DNA, RNA & gene expression" },
  { id: "bb-cell", section: "bb", unit: "Biology", name: "Cell biology & membranes" },
  { id: "bb-systems", section: "bb", unit: "Biology", name: "Organ systems & physiology" },
  { id: "bb-immune", section: "bb", unit: "Biology", name: "Immune system" },
  { id: "bb-evolution", section: "bb", unit: "Biology", name: "Evolution & genetics" },
  { id: "ps-behavior", section: "ps", unit: "Psychology", name: "Learning, memory & cognition" },
  { id: "ps-neuro", section: "ps", unit: "Psychology", name: "Sensation, perception & neuro" },
  { id: "ps-dev", section: "ps", unit: "Psychology", name: "Development & identity" },
  { id: "ps-social", section: "ps", unit: "Sociology", name: "Social structure & interaction" },
  { id: "ps-health", section: "ps", unit: "Sociology", name: "Health disparities & behavior change" },
];


export const OPEN_SOURCE_CARDS: McatCard[] = (openCards as any[]).map((c) => ({
  id: String(c.id),
  section: c.section as McatSectionId,
  topic: String(c.topic || "Imported"),
  front: String(c.front || ""),
  back: String(c.back || ""),
}));

export const SEED_CARDS: McatCard[] = [
  { id: "s-cp-1", section: "cp", topic: "Acids/Bases", front: "Henderson–Hasselbalch equation?", back: "pH = pKa + log([A⁻]/[HA]). At pKa, [A⁻]=[HA] and pH=pKa." },
  { id: "s-cp-2", section: "cp", topic: "Thermo", front: "When is a reaction spontaneous (ΔG)?", back: "ΔG < 0. ΔG = ΔH − TΔS." },
  { id: "s-cp-3", section: "cp", topic: "Physics", front: "Ohm's law and power?", back: "V = IR. P = IV = I²R = V²/R." },
  { id: "s-cp-4", section: "cp", topic: "Physics", front: "Bernoulli's principle (intuition)?", back: "Higher velocity ↔ lower pressure. P + ½ρv² + ρgh = constant (ideal flow)." },
  { id: "s-cp-5", section: "cp", topic: "Electrochem", front: "Oxidation vs reduction & where?", back: "Oxidation is loss of e⁻ (anode). Reduction is gain (cathode). An Ox, Red Cat." },
  { id: "s-bb-1", section: "bb", topic: "Metabolism", front: "Net ATP from glycolysis?", back: "2 ATP net, 2 NADH, 2 pyruvate per glucose." },
  { id: "s-bb-2", section: "bb", topic: "Metabolism", front: "Final electron acceptor in ETC?", back: "O₂, which becomes water. Proton gradient drives ATP synthase." },
  { id: "s-bb-3", section: "bb", topic: "Enzymes", front: "Competitive vs noncompetitive inhibition?", back: "Competitive: Km↑, Vmax same. Noncompetitive: Km same, Vmax↓." },
  { id: "s-bb-4", section: "bb", topic: "Amino Acids", front: "Acidic vs basic amino acids?", back: "Acidic: Asp, Glu. Basic: Lys, Arg, His." },
  { id: "s-bb-5", section: "bb", topic: "Genetics", front: "Central dogma?", back: "DNA →(transcription)→ mRNA →(translation)→ protein." },
  { id: "s-ps-1", section: "ps", topic: "Learning", front: "Classical vs operant conditioning?", back: "Classical: involuntary response paired with stimulus. Operant: behavior shaped by consequences." },
  { id: "s-ps-2", section: "ps", topic: "Memory", front: "Proactive vs retroactive interference?", back: "Proactive: old interferes with new. Retroactive: new interferes with old." },
  { id: "s-ps-3", section: "ps", topic: "Sociology", front: "Three major sociological paradigms?", back: "Functionalism, conflict theory, symbolic interactionism." },
  { id: "s-ps-4", section: "ps", topic: "Social Psych", front: "Fundamental attribution error?", back: "Over-weight dispositional causes and under-weight situational causes for others' behavior." },
  { id: "s-ps-5", section: "ps", topic: "Neuro", front: "Amygdala, hippocampus, hypothalamus roles?", back: "Amygdala: fear/emotion. Hippocampus: new declarative memory. Hypothalamus: homeostasis/endocrine." },
  ...OPEN_SOURCE_CARDS,
];

const OPEN_BANK_QUESTIONS: McatQuestion[] = ((openBank as any).questions || []).map((q: any) => ({
  id: String(q.id),
  section: q.section as McatSectionId,
  topic: String(q.topic || "General"),
  subtopic: q.subtopic || undefined,
  difficulty: q.difficulty || undefined,
  passageId: q.passageId || undefined,
  passage: q.passage || undefined,
  stem: String(q.stem || ""),
  options: Array.isArray(q.options) ? q.options.map(String) : [],
  answer: Number(q.answer ?? 0),
  explanation: String(q.explanation || ""),
  source: q.source || (openBank as any)?.source?.name || "Open source",
}));

export const SEED_QUESTIONS: McatQuestion[] = [
  {
    id: "q-cp-1", section: "cp", topic: "Acids, bases & buffers",
    stem: "A buffer contains equal concentrations of acetic acid (pKa 4.76) and acetate. What is the pH?",
    options: ["2.38", "4.76", "7.00", "9.52"], answer: 1,
    explanation: "When [A⁻]=[HA], log(1)=0 so pH=pKa=4.76."
  },
  {
    id: "q-cp-2", section: "cp", topic: "Work, energy & momentum",
    stem: "A 2 kg block slides down a frictionless incline and loses 10 m of height. Ignoring air resistance, what is its speed at the bottom? (g=10 m/s²)",
    options: ["10 m/s", "14 m/s", "20 m/s", "100 m/s"], answer: 1,
    explanation: "mgh = ½mv² → v = sqrt(2gh) = sqrt(200) ≈ 14.1 m/s."
  },
  {
    id: "q-bb-1", section: "bb", topic: "Metabolism & bioenergetics",
    stem: "Which process directly produces the most ATP per glucose molecule under aerobic conditions?",
    options: ["Glycolysis", "Citric acid cycle", "Oxidative phosphorylation", "Pyruvate dehydrogenase reaction"], answer: 2,
    explanation: "Oxidative phosphorylation yields ~26-28 ATP via the ETC/proton gradient; glycolysis nets 2 and CAC directly yields 2 GTP/ATP equivalents."
  },
  {
    id: "q-bb-2", section: "bb", topic: "Amino acids, proteins & enzymes",
    stem: "A competitive inhibitor is added to an enzyme-catalyzed reaction. Which change is expected?",
    options: ["Vmax decreases, Km unchanged", "Vmax unchanged, Km increases", "Both Vmax and Km decrease", "Vmax increases, Km decreases"], answer: 1,
    explanation: "Competitive inhibitors compete at the active site; enough substrate can outcompete them (Vmax same) but apparent Km rises."
  },
  {
    id: "q-ps-1", section: "ps", topic: "Learning, memory & cognition",
    stem: "A student stops checking a defunct vending machine after repeated failed attempts. This is best described as:",
    options: ["Classical conditioning", "Extinction of operant behavior", "Sensitization", "Negative reinforcement"], answer: 1,
    explanation: "Operant extinction occurs when a previously reinforced behavior no longer produces reinforcement and decreases."
  },
  {
    id: "q-ps-2", section: "ps", topic: "Social structure & interaction",
    stem: "A researcher attributes a stranger's rude comment to personality while ignoring situational stressors. This illustrates:",
    options: ["Self-serving bias", "Fundamental attribution error", "Confirmation bias", "Stereotype threat"], answer: 1,
    explanation: "Fundamental attribution error is over-attributing others' behavior to disposition and underweighting situation."
  },
  {
    id: "q-cars-1", section: "cars", topic: "Reasoning Beyond the Text",
    passage: "An author argues that public parks improve civic life by creating unplanned encounters among strangers, which weakens rigid social boundaries.",
    stem: "Which finding would most strengthen the author's argument?",
    options: [
      "Cities with more parks report more cross-neighborhood social ties",
      "Parks require public funding that could be used for transit",
      "Some park visitors prefer solitary activities",
      "Private gyms also create social interaction"
    ], answer: 0,
    explanation: "More cross-neighborhood ties directly supports the claim that parks produce unplanned encounters that weaken boundaries."
  },
  {
    id: "q-cp-3", section: "cp", topic: "Acids, bases & buffers",
    stem: "A solution has [H+] = 1.0 x 10^-5 M. What is its pH?",
    options: ["3", "5", "7", "9"], answer: 1,
    explanation: "pH = -log[H+] = -log(10^-5) = 5."
  },
  {
    id: "q-cp-4", section: "cp", topic: "Electrochemistry",
    stem: "In a galvanic cell, which statement is true?",
    options: ["The anode is positive and reduction occurs there", "The cathode is positive and reduction occurs there", "Electrons flow from cathode to anode", "The reaction is nonspontaneous"], answer: 1,
    explanation: "Galvanic cells are spontaneous. Reduction occurs at the cathode; in a galvanic cell the cathode is positive and electrons flow anode -> cathode."
  },
  {
    id: "q-cp-5", section: "cp", topic: "Kinetics & equilibrium",
    stem: "For the reaction 2A + B -> C, the rate law is rate = k[A]^2[B]. Doubling [A] and halving [B] will change the rate by a factor of:",
    options: ["1/2", "1", "2", "4"], answer: 2,
    explanation: "Rate scales by (2)^2 * (1/2) = 4 * 0.5 = 2."
  },
  {
    id: "q-cp-6", section: "cp", topic: "Fluids & pressure",
    stem: "A block floats with 25% of its volume above water. What is the block's density?",
    options: ["250 kg/m^3", "750 kg/m^3", "1000 kg/m^3", "1250 kg/m^3"], answer: 1,
    explanation: "Floating: fraction submerged = rho_object/rho_fluid = 0.75, so density = 0.75*1000 = 750 kg/m^3."
  },
  {
    id: "q-cp-7", section: "cp", topic: "Circuits & electrostatics",
    stem: "Two resistors, 6 Ω and 3 Ω, are connected in parallel across a 12 V battery. What is the total current?",
    options: ["1 A", "2 A", "4 A", "6 A"], answer: 3,
    explanation: "Req = (6*3)/(6+3)=2 Ω. I = V/R = 12/2 = 6 A."
  },
  {
    id: "q-cp-8", section: "cp", topic: "Waves, sound & optics",
    stem: "Light travels from air (n=1.0) into water (n=1.33). Which is true?",
    options: ["Speed increases and light bends away from normal", "Speed decreases and light bends toward normal", "Frequency decreases", "Wavelength increases"], answer: 1,
    explanation: "Entering higher n slows light and bends it toward the normal. Frequency stays the same; wavelength decreases."
  },
  {
    id: "q-cp-9", section: "cp", topic: "Functional groups & reactions",
    stem: "Which substrate is most likely to undergo an SN2 reaction?",
    options: ["Tert-butyl bromide", "Isopropyl bromide", "Ethyl bromide", "2-bromo-2-methylpropane"], answer: 2,
    explanation: "SN2 favors less steric hindrance: methyl/primary > secondary >> tertiary. Ethyl bromide is primary."
  },
  {
    id: "q-cp-10", section: "cp", topic: "Thermochemistry & thermodynamics",
    stem: "A reaction has ΔH < 0 and ΔS > 0. This reaction is:",
    options: ["Spontaneous only at high temperatures", "Spontaneous only at low temperatures", "Spontaneous at all temperatures", "Nonspontaneous at all temperatures"], answer: 2,
    explanation: "ΔG = ΔH - TΔS. With negative ΔH and positive ΔS, ΔG is negative at all temperatures."
  },
  {
    id: "q-bb-3", section: "bb", topic: "DNA, RNA & gene expression",
    stem: "A mutation changes a codon from UAU (tyrosine) to UAA. This is best classified as:",
    options: ["Missense mutation", "Silent mutation", "Nonsense mutation", "Frameshift mutation"], answer: 2,
    explanation: "UAA is a stop codon, so the mutation creates premature termination: a nonsense mutation."
  },
  {
    id: "q-bb-4", section: "bb", topic: "Cell biology & membranes",
    stem: "Which organelle is most directly responsible for modifying and sorting proteins for secretion?",
    options: ["Rough ER", "Golgi apparatus", "Lysosome", "Peroxisome"], answer: 1,
    explanation: "Proteins are synthesized in rough ER, then modified/sorted/packaged in the Golgi for secretion or delivery."
  },
  {
    id: "q-bb-5", section: "bb", topic: "Organ systems & physiology",
    stem: "An increase in blood CO2 will most directly cause which change?",
    options: ["Increased blood pH", "Decreased respiratory rate", "Increased H+ concentration", "Left shift of hemoglobin curve"], answer: 2,
    explanation: "CO2 + H2O <-> H2CO3 <-> H+ + HCO3-. More CO2 increases H+ (lower pH), promotes right shift and increased ventilation."
  },
  {
    id: "q-bb-6", section: "bb", topic: "Immune system",
    stem: "Which cells are primarily responsible for producing antibodies?",
    options: ["Cytotoxic T cells", "Helper T cells", "Plasma B cells", "Macrophages"], answer: 2,
    explanation: "Activated B cells differentiate into plasma cells, which secrete antibodies."
  },
  {
    id: "q-bb-7", section: "bb", topic: "Evolution & genetics",
    stem: "In a Hardy-Weinberg population, if q = 0.2, what is the frequency of heterozygotes?",
    options: ["0.04", "0.16", "0.32", "0.64"], answer: 2,
    explanation: "p = 1 - q = 0.8. Heterozygotes = 2pq = 2*0.8*0.2 = 0.32."
  },
  {
    id: "q-bb-8", section: "bb", topic: "Metabolism & bioenergetics",
    stem: "During prolonged fasting, which process becomes most important for maintaining blood glucose?",
    options: ["Glycogenesis", "Gluconeogenesis", "Fatty acid synthesis", "Pentose phosphate pathway"], answer: 1,
    explanation: "Gluconeogenesis in liver (and kidney) produces glucose from non-carbohydrate sources during fasting."
  },
  {
    id: "q-bb-9", section: "bb", topic: "Amino acids, proteins & enzymes",
    stem: "At physiological pH (7.4), which amino acid side chain is most likely positively charged?",
    options: ["Aspartate", "Glutamate", "Lysine", "Serine"], answer: 2,
    explanation: "Lysine has a basic side chain with pKa ~10.5, so it is protonated/positively charged around pH 7.4."
  },
  {
    id: "q-ps-3", section: "ps", topic: "Sensation, perception & neuro",
    stem: "According to Weber's law, the just noticeable difference is:",
    options: ["A constant absolute amount", "A constant proportion of the original stimulus", "Independent of stimulus intensity", "Only applicable to vision"], answer: 1,
    explanation: "Weber's law states JND is proportional to stimulus magnitude (constant ratio)."
  },
  {
    id: "q-ps-4", section: "ps", topic: "Learning, memory & cognition",
    stem: "A child receives candy every fifth time they clean their room. This is which reinforcement schedule?",
    options: ["Fixed interval", "Variable interval", "Fixed ratio", "Variable ratio"], answer: 2,
    explanation: "Reward after a set number of responses is fixed ratio. Variable ratio would vary the number of responses."
  },
  {
    id: "q-ps-5", section: "ps", topic: "Development & identity",
    stem: "According to Erikson, the primary psychosocial conflict of adolescence is:",
    options: ["Trust vs. mistrust", "Industry vs. inferiority", "Identity vs. role confusion", "Intimacy vs. isolation"], answer: 2,
    explanation: "Adolescence is characterized by identity vs. role confusion."
  },
  {
    id: "q-ps-6", section: "ps", topic: "Health disparities & behavior change",
    stem: "A neighborhood has limited grocery stores but many fast-food outlets, contributing to poor diet. This is best described as:",
    options: ["Individual choice alone", "A social determinant of health", "Genetic drift", "Confirmation bias"], answer: 1,
    explanation: "Food environment/access is a social determinant affecting health outcomes."
  },
  {
    id: "q-ps-7", section: "ps", topic: "Social structure & interaction",
    stem: "A sociologist studies how shared symbols give meaning to doctor-patient interactions. This approach is most consistent with:",
    options: ["Conflict theory", "Functionalism", "Symbolic interactionism", "Biological determinism"], answer: 2,
    explanation: "Symbolic interactionism focuses on micro-level meaning-making through symbols and interactions."
  },
  {
    id: "q-ps-8", section: "ps", topic: "Learning, memory & cognition",
    stem: "After learning a new phone number, a person has trouble recalling their old one. This is:",
    options: ["Proactive interference", "Retroactive interference", "Anterograde amnesia", "Priming"], answer: 1,
    explanation: "New information interfering with old recall is retroactive interference."
  },
  {
    id: "q-cars-2", section: "cars", topic: "Foundations of Comprehension",
    passage: "A historian notes that early newspapers did not merely report events; they shaped political identity by choosing which events counted as public concerns.",
    stem: "The author's main claim is that early newspapers:",
    options: ["Were neutral records of facts", "Influenced public identity through selection and framing", "Avoided political topics", "Were less important than speeches"], answer: 1,
    explanation: "The passage emphasizes shaping political identity by selecting what counted as public concerns."
  },
  {
    id: "q-cars-3", section: "cars", topic: "Reasoning Within the Text",
    passage: "A critic argues that a novel's chaotic structure mirrors the protagonist's confusion, making the reader experience uncertainty rather than simply observe it.",
    stem: "Which assumption underlies the critic's argument?",
    options: ["Readers never notice narrative structure", "Form can produce an emotional/cognitive effect in readers", "Confusion is always a flaw in novels", "Authors cannot control reader experience"], answer: 1,
    explanation: "The claim depends on structure (form) affecting reader experience."
  },
  {
    id: "q-cars-4", section: "cars", topic: "Reasoning Beyond the Text",
    passage: "An essayist claims that mandatory volunteer programs weaken the moral value of service because choice is essential to genuine generosity.",
    stem: "Which policy would the essayist most likely support?",
    options: ["Requiring volunteer hours for graduation", "Punishing students who do not volunteer", "Offering incentives but allowing students to choose service", "Replacing all service with donations"], answer: 2,
    explanation: "Choice-preserving incentives align with the claim that choice is essential to genuine generosity."
  },
  {
    id: "q-cp-11", section: "cp", topic: "Atomic structure & periodic trends",
    stem: "Which element has the highest electronegativity?",
    options: ["Oxygen", "Fluorine", "Chlorine", "Nitrogen"], answer: 1,
    explanation: "Fluorine is the most electronegative element."
  },
  {
    id: "q-cp-12", section: "cp", topic: "Kinematics & forces",
    stem: "A 5 kg object experiences a net force of 20 N. What is its acceleration?",
    options: ["2 m/s^2", "4 m/s^2", "10 m/s^2", "100 m/s^2"], answer: 1,
    explanation: "F=ma => a=F/m=20/5=4 m/s^2."
  },
  {
    id: "q-bb-10", section: "bb", topic: "Cell biology & membranes",
    stem: "Which transport process requires ATP directly?",
    options: ["Facilitated diffusion", "Osmosis", "Na+/K+ pump activity", "Oxygen diffusion"], answer: 2,
    explanation: "The Na+/K+ ATPase uses ATP directly for primary active transport."
  },
  {
    id: "q-ps-9", section: "ps", topic: "Sensation, perception & neuro",
    stem: "Damage to the hippocampus would most impair:",
    options: ["Formation of new declarative memories", "Basic reflexes", "Vision acuity", "Hearing pitch detection"], answer: 0,
    explanation: "Hippocampus is critical for forming new declarative/explicit memories."
  },
  {
    id: "q-ps-10", section: "ps", topic: "Social structure & interaction",
    stem: "A hospital's policies unintentionally disadvantage low-income patients. A conflict theorist would most likely focus on:",
    options: ["Shared symbols in doctor-patient greetings", "How power and resource inequality shape outcomes", "Individual personality traits", "Neurotransmitter levels"], answer: 1,
    explanation: "Conflict theory emphasizes power, inequality, and resource distribution."
  },
  {
    id: "q-cp-13", section: "cp", topic: "Acids, bases & buffers",
    stem: "Which mixture would make the best buffer at pH 4.8?",
    options: ["HCl and NaCl", "Acetic acid/acetate (pKa 4.76)", "NaOH and NaCl", "Ammonia/ammonium (pKa 9.25)"], answer: 1,
    explanation: "Buffers work best when pH is near pKa of the weak acid/conjugate base pair."
  },
  {
    id: "q-cp-14", section: "cp", topic: "Work, energy & momentum",
    stem: "A 1 kg ball moving at 4 m/s collides and sticks to a 1 kg stationary ball. What is their final velocity?",
    options: ["1 m/s", "2 m/s", "4 m/s", "8 m/s"], answer: 1,
    explanation: "Inelastic collision conserves momentum: (1*4) = (2*v) => v=2 m/s."
  },
  {
    id: "q-cp-15", section: "cp", topic: "Functional groups & reactions",
    stem: "LiAlH4 is best described as a:",
    options: ["Strong oxidizing agent", "Strong reducing agent", "Weak acid", "Radical initiator"], answer: 1,
    explanation: "LiAlH4 is a strong hydride reducing agent (reduces carbonyls, carboxylic acids, etc.)."
  },
  {
    id: "q-bb-11", section: "bb", topic: "Organ systems & physiology",
    stem: "Aldosterone primarily acts to:",
    options: ["Decrease Na+ reabsorption", "Increase Na+ reabsorption and K+ secretion", "Increase glucose uptake into muscle", "Decrease blood pressure by vasodilation only"], answer: 1,
    explanation: "Aldosterone increases Na+ reabsorption (water follows) and promotes K+ secretion in nephron."
  },
  {
    id: "q-bb-12", section: "bb", topic: "Genetics & inheritance",
    stem: "A father with an X-linked recessive condition and an unaffected mother (not carrier) will have daughters who are:",
    options: ["All affected", "All carriers", "All unaffected non-carriers", "50% affected"], answer: 1,
    explanation: "Daughters receive affected X from father and normal X from mother, making them carriers (assuming recessive)."
  },
  {
    id: "q-bb-13", section: "bb", topic: "DNA, RNA & gene expression",
    stem: "Which enzyme synthesizes RNA from a DNA template?",
    options: ["DNA polymerase", "RNA polymerase", "DNA ligase", "Reverse transcriptase"], answer: 1,
    explanation: "RNA polymerase performs transcription (DNA -> RNA)."
  },
  {
    id: "q-ps-11", section: "ps", topic: "Disorders, attitudes & behavior change",
    stem: "A person with persistent low mood, anhedonia, and sleep changes for 3 weeks is most consistent with:",
    options: ["Major depressive disorder", "Generalized anxiety disorder", "Schizophrenia", "Antisocial personality disorder"], answer: 0,
    explanation: "Low mood/anhedonia with duration and functional symptoms suggests major depressive disorder (clinical diagnosis requires full criteria)."
  },
  {
    id: "q-ps-12", section: "ps", topic: "Health disparities & behavior change",
    stem: "Believing you can control your own health outcomes most reflects:",
    options: ["External locus of control", "Internal locus of control", "Learned helplessness", "Fundamental attribution error"], answer: 1,
    explanation: "Internal locus of control means attributing outcomes to one's own actions/choices."
  },
  {
    id: "q-cars-5", section: "cars", topic: "Foundations of Comprehension",
    passage: "A philosopher argues that technology does not merely provide tools; it changes what people consider possible, thereby reshaping social goals.",
    stem: "The passage suggests technology influences society by:",
    options: ["Eliminating all social goals", "Expanding perceived possibilities and shifting goals", "Only affecting engineers", "Preventing social change"], answer: 1,
    explanation: "Main claim: technology reshapes what seems possible and therefore reshapes goals."
  },
  ...OPEN_BANK_QUESTIONS,
];

export function getSection(id: McatSectionId) {
  return MCAT_SECTIONS.find((s) => s.id === id)!;
}
