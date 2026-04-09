import type { QuestionInput } from "@/lib/types";

export const sampleQuestions: QuestionInput[] = [
  {
    prompt: "Which electrolyte abnormality is classically associated with peaked T waves on ECG?",
    options: ["Hyponatremia", "Hypokalemia", "Hyperkalemia", "Hypocalcemia", "Hypermagnesemia"],
    correctOptionIndex: 2,
    explanation:
      "Hyperkalemia changes cardiac conduction and can produce peaked T waves early, followed by widening of the QRS complex as the level rises further.",
    wrongReasons: [
      "Hyponatremia mainly causes neurologic symptoms rather than a peaked-T-wave ECG pattern.",
      "Hypokalemia more often causes flattened T waves, U waves, and ventricular irritability.",
      "Hyperkalemia is the classic cause of peaked T waves because excess potassium alters repolarization.",
      "Hypocalcemia is more closely linked to QT prolongation than to peaked T waves.",
      "Hypermagnesemia more often causes bradycardia and diminished reflexes rather than the classic peaked-T-wave pattern."
    ],
    teachingPearl:
      "When an ECG suddenly shows peaked T waves, always review potassium quickly because the rhythm can deteriorate fast.",
    coreTakeaway: "Peaked T waves should make hyperkalemia jump high on the differential."
  },
  {
    prompt: "A patient with asthma is in acute distress and cannot finish sentences. What is the best first treatment?",
    options: [
      "Oral antihistamine",
      "Inhaled short-acting beta agonist",
      "Long-acting beta agonist alone",
      "Antibiotics",
      "Inhaled corticosteroid alone"
    ],
    correctOptionIndex: 1,
    explanation:
      "Acute asthma symptoms are treated first with a rescue bronchodilator, typically an inhaled short-acting beta agonist such as albuterol.",
    wrongReasons: [
      "Antihistamines do not reverse acute bronchospasm quickly enough.",
      "A short-acting beta agonist is the standard first-line rescue treatment for acute asthma symptoms.",
      "Long-acting beta agonists are not rescue medications and should not be used alone in asthma.",
      "Antibiotics do not treat bronchospasm unless there is a separate bacterial infection.",
      "An inhaled corticosteroid is a controller medication and does not act fast enough to be the first immediate step."
    ],
    teachingPearl:
      "In any acute wheezing patient, decide first whether you need rescue bronchodilation, not long-term control therapy.",
    coreTakeaway: "Acute asthma gets rescue bronchodilation first."
  },
  {
    prompt: "Which vessel carries oxygenated blood from the lungs back to the heart?",
    options: ["Pulmonary artery", "Superior vena cava", "Pulmonary vein", "Aorta", "Inferior vena cava"],
    correctOptionIndex: 2,
    explanation:
      "Pulmonary veins return oxygenated blood from the lungs to the left atrium, which is the exception to the usual rule that veins carry deoxygenated blood.",
    wrongReasons: [
      "The pulmonary artery carries deoxygenated blood from the right ventricle to the lungs.",
      "The superior vena cava returns deoxygenated blood from the upper body to the right atrium.",
      "The pulmonary vein is correct because it returns oxygenated blood to the left atrium.",
      "The aorta distributes oxygenated blood from the left ventricle to the systemic circulation, not from the lungs to the heart.",
      "The inferior vena cava returns deoxygenated blood from the lower body to the right atrium."
    ],
    teachingPearl:
      "The pulmonary circulation is the common exam exception: the pulmonary artery is deoxygenated and the pulmonary vein is oxygenated.",
    coreTakeaway: "Pulmonary veins bring oxygenated blood to the left atrium."
  },
  {
    prompt: "Which organism is most strongly associated with peptic ulcer disease?",
    options: [
      "Helicobacter pylori",
      "Escherichia coli",
      "Staphylococcus aureus",
      "Mycoplasma pneumoniae",
      "Clostridioides difficile"
    ],
    correctOptionIndex: 0,
    explanation:
      "Helicobacter pylori colonizes the gastric mucosa and is a major cause of peptic ulcer disease, especially duodenal ulcers.",
    wrongReasons: [
      "Helicobacter pylori is correct because it is a major driver of peptic ulcer disease.",
      "Escherichia coli can cause GI illness, but it is not the classic cause of peptic ulcers.",
      "Staphylococcus aureus causes skin and soft-tissue infections more commonly than peptic ulcers.",
      "Mycoplasma pneumoniae is mainly linked to atypical pneumonia.",
      "Clostridioides difficile is associated with antibiotic-related colitis rather than peptic ulcer disease."
    ],
    teachingPearl:
      "When ulcer questions ask for the classic organism, think H. pylori first and NSAIDs second as a noninfectious cause.",
    coreTakeaway: "H. pylori is the classic infectious cause of peptic ulcer disease."
  },
  {
    prompt: "Which vitamin deficiency causes scurvy?",
    options: ["Vitamin A", "Vitamin B12", "Vitamin C", "Vitamin D", "Vitamin K"],
    correctOptionIndex: 2,
    explanation:
      "Scurvy results from vitamin C deficiency, which impairs collagen synthesis and can cause bleeding gums, bruising, and poor wound healing.",
    wrongReasons: [
      "Vitamin A deficiency is more associated with night blindness and xerophthalmia.",
      "Vitamin B12 deficiency causes megaloblastic anemia and neurologic findings, not scurvy.",
      "Vitamin C deficiency causes defective collagen formation and therefore scurvy.",
      "Vitamin D deficiency is associated with osteomalacia or rickets.",
      "Vitamin K deficiency causes a clotting-factor problem rather than the collagen defect seen in scurvy."
    ],
    teachingPearl:
      "If a deficiency question centers on gums, bruising, or collagen, vitamin C is the fastest association.",
    coreTakeaway: "Scurvy is caused by vitamin C deficiency."
  },
  {
    prompt: "In adults, which chamber has the thickest wall because it pumps against the highest pressure?",
    options: ["Right atrium", "Left atrium", "Right ventricle", "Left ventricle", "Right and left ventricles are equally thick"],
    correctOptionIndex: 3,
    explanation:
      "The left ventricle must generate systemic arterial pressure, so its muscular wall is thicker than the other cardiac chambers.",
    wrongReasons: [
      "The right atrium is thin-walled because it mainly receives venous blood.",
      "The left atrium helps fill the ventricle but does not pump against systemic resistance.",
      "The right ventricle pumps to the low-pressure pulmonary circuit, so it is not the thickest.",
      "The left ventricle is correct because it pumps into the high-pressure systemic circulation.",
      "The ventricles are not equally thick because the left ventricle has much greater muscle to support systemic afterload."
    ],
    teachingPearl:
      "When a structure works against systemic afterload, expect it to have the most muscle behind it.",
    coreTakeaway: "The left ventricle is the thickest chamber."
  },
  {
    prompt: "Which screening test is used to measure long-term glycemic control over roughly 3 months?",
    options: ["Fasting insulin", "Hemoglobin A1c", "Serum ketones", "Random cortisol", "Finger-stick glucose"],
    correctOptionIndex: 1,
    explanation:
      "Hemoglobin A1c reflects the average degree of hemoglobin glycation across the lifespan of red blood cells, roughly 2 to 3 months.",
    wrongReasons: [
      "Fasting insulin does not summarize average glycemia over several months.",
      "Hemoglobin A1c is correct because it reflects average blood glucose over the prior 2 to 3 months.",
      "Serum ketones indicate acute metabolic status, not long-term control.",
      "Random cortisol is unrelated to routine diabetes monitoring.",
      "A finger-stick glucose value reflects one point in time, not average glycemia over months."
    ],
    teachingPearl:
      "If a question asks about trends over months instead of a single moment, A1c is usually the best fit.",
    coreTakeaway: "A1c estimates average glycemic control over the prior few months."
  },
  {
    prompt: "What is the most appropriate immediate action when a patient is found unresponsive and pulseless?",
    options: [
      "Check blood pressure",
      "Start high-quality CPR",
      "Give oral glucose",
      "Wait for a physician",
      "Apply a pulse oximeter only"
    ],
    correctOptionIndex: 1,
    explanation:
      "In a pulseless unresponsive patient, the immediate priority is high-quality CPR while activating the emergency response system and obtaining a defibrillator if indicated.",
    wrongReasons: [
      "Blood pressure measurement should not delay resuscitation in a pulseless patient.",
      "Starting high-quality CPR immediately is the lifesaving first step.",
      "Oral glucose is unsafe and not relevant in a pulseless patient.",
      "Definitive care should not be delayed while waiting for another team member.",
      "Monitoring alone must not delay chest compressions in a pulseless patient."
    ],
    teachingPearl:
      "For emergency algorithms, always ask which action restores perfusion fastest and most reliably.",
    coreTakeaway: "Pulseless and unresponsive means start CPR now."
  },
  {
    prompt: "Which part of the nephron is primarily responsible for the bulk reabsorption of filtered sodium and water?",
    options: [
      "Proximal convoluted tubule",
      "Loop of Henle only",
      "Distal convoluted tubule",
      "Collecting duct only",
      "Glomerulus"
    ],
    correctOptionIndex: 0,
    explanation:
      "The proximal convoluted tubule reabsorbs the majority of filtered sodium, water, bicarbonate, glucose, and amino acids.",
    wrongReasons: [
      "The proximal convoluted tubule is correct because it performs the largest share of reabsorption.",
      "The loop of Henle is important for concentration gradients, but it is not where the bulk of sodium and water reabsorption occurs overall.",
      "The distal convoluted tubule fine-tunes electrolyte balance rather than handling most reabsorption.",
      "The collecting duct provides regulated final adjustments, not the bulk workload.",
      "The glomerulus filters plasma but does not perform bulk sodium and water reabsorption."
    ],
    teachingPearl:
      "When you see the phrase bulk reabsorption, the proximal tubule is usually the best answer.",
    coreTakeaway: "Most filtered sodium and water are reabsorbed in the proximal tubule."
  }
];
