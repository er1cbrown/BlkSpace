import type { McatSectionId } from "./types";

export interface KhanLesson {
  id: string;
  unit: string;
  foundation: string;
  section: McatSectionId;
  title: string;
  objectives: string[];
  kahnUrl: string;
}

const KA = "https://www.khanacademy.org/test-prep/mcat";

export const KHAN_MCAT_UNITS: { id: string; title: string; section: McatSectionId; url: string; lessons: string[] }[] = [
  { id:"u1", title:"Unit 1: Welcome to the MCAT course", section:"cp", url:`${KA}`, lessons:[
    "About the MCAT and how to use this course","Intro to the MCAT","How to use this course as main study resource","How to supplement with AAMC materials","Study plan and test-day strategy"
  ]},
  { id:"u2", title:"Unit 2: Practice Passages — Biological & Biochemical Foundations", section:"bb", url:`${KA}/biological-and-biochemical-foundations-of-living-systems`, lessons:[
    "Bio/biochem passage strategy","Amino acids/proteins passage practice","Enzymes/kinetics passage practice","DNA/genetics passage practice","Metabolism passage practice","Cells/organ systems passage practice"
  ]},
  { id:"u3", title:"Unit 3: Practice Passages — Chemical & Physical Foundations", section:"cp", url:`${KA}/chemical-and-physical-foundations-of-biological-systems`, lessons:[
    "Chem/phys passage strategy","General chemistry passage practice","Physics/mechanics passage practice","Fluids/circuits passage practice","Organic chemistry passage practice","Biochemistry/physics crossover practice"
  ]},
  { id:"u4", title:"Unit 4: Practice Passages — Psychological, Social, & Biological Foundations", section:"ps", url:`${KA}/psychological-social-and-biological-foundations-of-behavior`, lessons:[
    "P/S passage strategy","Behavior/learning passage practice","Sensation/perception passage practice","Memory/cognition passage practice","Social structure passage practice","Health disparities passage practice"
  ]},
  { id:"u5", title:"Unit 5: Practice Passages — Critical Analysis and Reasoning Skills (CARS)", section:"cars", url:`${KA}/critical-analysis-and-reasoning-skills`, lessons:[
    "CARS timing and passage mapping","Foundations of comprehension practice","Reasoning within the text practice","Reasoning beyond the text practice","CARS review and error log"
  ]},
  { id:"u6", title:"Unit 6: Foundation 1 — Biomolecules", section:"bb", url:`${KA}/biomolecules`, lessons:[
    "Amino acids and proteins","Protein structure and folding","Enzyme structure and function","Enzyme kinetics","DNA","DNA replication and repair","Genetic code and transcription","Translation","Eukaryotic gene regulation","Recombinant DNA and biotechnology","Evolution and population genetics","Principles of bioenergetics","Carbohydrates","Glycolysis, gluconeogenesis, PPP","Krebs cycle and oxidative phosphorylation","Fat and protein metabolism","Endocrine regulation of metabolism"
  ]},
  { id:"u7", title:"Unit 7: Foundation 2 — Cells", section:"bb", url:`${KA}/cells`, lessons:[
    "Cell membrane overview","Membrane transport","Cell-cell interactions","Eukaryotic cells","Cytoskeleton","Prokaryotes and bacteria","Viruses","Cell division","Embryology","Cellular development and specialization"
  ]},
  { id:"u8", title:"Unit 8: Foundation 3 — Organ systems", section:"bb", url:`${KA}/organ-systems`, lessons:[
    "Biological basis of behavior: nervous system","Neural cells and synapses","Neural signaling","Endocrine system and hormones","Circulatory system","Respiratory system","Lymphatic and immune system","Renal system","Gastrointestinal system","Muscular system","Skeletal system","Integumentary system","Reproductive system"
  ]},
  { id:"u9", title:"Unit 9: Foundation 4 — Physical processes", section:"cp", url:`${KA}/physical-processes`, lessons:[
    "Vectors and scalars","Translational motion and forces","Work and energy","Fluids","Gas phase","Electrostatics and circuits","Magnetism","Sound","Light and electromagnetic radiation","Geometrical optics","Atomic nucleus and decay"
  ]},
  { id:"u10", title:"Unit 10: Foundation 5 — Chemical processes", section:"cp", url:`${KA}/chemical-processes`, lessons:[
    "Atomic structure and periodic trends","Stoichiometry","Thermodynamics","Kinetics","Equilibrium","Acid/base equilibria","Redox reactions","Separations and purifications","Molecular structure and spectroscopy","Aldehydes and ketones","Carboxylic acids and derivatives","Amines and biological molecules"
  ]},
  { id:"u11", title:"Unit 11: Foundation 6 — Processing the environment", section:"ps", url:`${KA}/behavior/processing-the-environment`, lessons:[
    "Sensory perception","Sight (vision)","Sound (audition)","Somatosensation","Taste and smell","Sleep and consciousness","Attention","Memory","Cognition","Language","Emotion","Stress"
  ]},
  { id:"u12", title:"Unit 12: Foundation 7 — Behavior", section:"ps", url:`${KA}/behavior`, lessons:[
    "Biological basis of behavior","Nervous system and behavior","Endocrine system and behavior","Human development","Personality","Psychological disorders","Motivation and attitudes","Learning","Biological basis of behavior: nervous system interactions"
  ]},
  { id:"u13", title:"Unit 13: Foundation 8 — Individuals and society", section:"ps", url:`${KA}/behavior/social-psychology`, lessons:[
    "Self-identity","Social thinking","Social interactions","Perception, prejudice, and bias","Stereotypes and discrimination","Social behavior and norms","Culture","Socialization"
  ]},
  { id:"u14", title:"Unit 14: Foundation 9 — Society and culture", section:"ps", url:`${KA}/behavior/society-and-culture`, lessons:[
    "Social structures","Demographics","Culture and society","Social institutions","Social stratification and inequality","Health and medicine (social determinants)","Social change"
  ]},
  { id:"u15", title:"Unit 15: Foundation 10 — Social inequality", section:"ps", url:`${KA}/behavior/social-inequality`, lessons:[
    "Social inequality overview","Class, status, and power","Global inequality","Health disparities","Segregation and discrimination","Social mobility and meritocracy","Intersectionality and community health"
  ]},
];
