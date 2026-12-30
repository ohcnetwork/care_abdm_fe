/**
 * NHA's "Standard Consent Language for Aadhaar" for creating a Healthcare Professional ID, word for
 * word from the HPR test case workbook (HPR-003 English, HPR-004 Hindi). It is legal text, so it is
 * not a translation key: the wording changes only with HPID_CONSENT_VERSION, here and in care_abdm_be.
 * The workbook's last Hindi sentence is cut off after "रखता"; its ending "हूं।" is completed here.
 */
export const HPID_CONSENT_VERSION = "1.0";

export type HpidConsentLanguage = "en" | "hi";

export const HPID_CONSENT: Record<
  HpidConsentLanguage,
  { name: string; title: string; agree: string; paragraphs: string[] }
> = {
  en: {
    name: "English",
    title: "Consent to use Aadhaar",
    agree: "I agree",
    paragraphs: [
      "I, hereby declare that I am voluntarily sharing my Aadhaar Number / Virtual ID and demographic information issued by UIDAI, with National Health Authority (NHA) for the sole purpose of creation of Healthcare Professional ID. I understand that my Healthcare Professional ID can be used and shared for purposes as may be notified by Ayushman Bharat Digital Mission (ABDM) from time to time including provision of healthcare services. Further, I am aware that my personal identifiable information (Name, Address, Age, Date of Birth, Gender and Photograph) may be made available to the entities working in the National Digital Health Ecosystem (NDHE) which inter alia includes stakeholders and entities such as healthcare professional (e.g. doctors), facilities (e.g. hospitals, laboratories) and data fiduciaries (e.g. health programmes), which are registered with or linked to the Ayushman Bharat Digital Mission (ABDM), and various processes there under. I authorize NHA to use my Aadhaar number / Virtual ID for performing Aadhaar based authentication with UIDAI as per the provisions of the Aadhaar (Targeted Delivery of Financial and other Subsidies, Benefits and Services) Act, 2016 for the aforesaid purpose. I understand that UIDAI will share my e-KYC details, or response of “Yes” with NHA upon successful authentication.",
      "I consciously choose to use Aadhaar number / Virtual ID for the purpose of availing benefits across the NDHE. I am aware that my personal identifiable information excluding Aadhaar number / VID number can be used and shared for purposes as mentioned above. I reserve the right to revoke the given consent at any point of time as per provisions of Aadhar Act and Regulations and other laws, rules and regulations.",
    ],
  },
  hi: {
    name: "हिन्दी",
    title: "आधार के उपयोग के लिए सहमति",
    agree: "मैं सहमत हूं",
    paragraphs: [
      "इसके द्वारा मैं यह स्पष्ट करता हूं कि मैं स्वैच्छिक रूप से हेल्थकेयर प्रोफेशनल आईडी बनाने के एकमात्र उद्देश्य के लिए राष्ट्रीय स्वास्थ्य प्राधिकरण (एनएचए) के साथ यूआईडीएआई (UIDAI) द्वारा जारी अपना आधार नंबर/ वर्चुअल आईडी और जनसांख्यिकीय जानकारी साझा कर रहा हूं। मैं भली भांति जानता हूं कि मेरी हेल्थकेयर प्रोफेशनल आईडी को आयुष्मान भारत डिजिटल मिशन (एबीडीएम) द्वारा समय-समय पर स्वास्थ्य सेवाओं के प्रावधान सहित अधिसूचित उद्देश्यों के लिए उपयोग और साझा किया जा सकता है। और इसके अलावा, मैं इस बात से भी अवगत हूँ कि मेरी व्यक्तिगत पहचान स्थापित करने योग्य जानकारी (नाम, पता, आयु, जन्म तिथि, लिंग और फोटोग्राफ) राष्ट्रीय डिजिटल स्वास्थ्य इकोसिस्टम (एनडीएचई) में काम करने वाली संस्थाओं को उपलब्ध कराई जा सकती है, जिसमें अन्य बातों के साथ-साथ हितधारक और संस्थाएं शामिल हैं जैसे कि आयुष्मान भारत डिजिटल मिशन (एबीडीएम) के साथ पंजीकृत या उससे जुड़े हुए स्वास्थ्य पेशेवर (जैसे डॉक्टर), सुविधाएं (जैसे अस्पताल, प्रयोगशालाएं) और डेटा प्रत्ययी (data fiduciaries) (जैसे स्वास्थ्य कार्यक्रम) और उसके तहत आने वाली विभिन्न प्रक्रियाएं। मैं उपरोक्त उद्देश्य के लिए आधार (वित्तीय और अन्य सब्सिडी, लाभ और सेवाओं की लक्षित डिलीवरी) अधिनियम, 2016 के प्रावधानों के अनुसार यूआईडीएआई (UIDAI) के साथ आधार आधारित प्रमाणीकरण करने के लिए एनएचए को मेरे आधार नंबर/ वर्चुअल आईडी का उपयोग करने के लिए अधिकृत करता हूं। मैं जनता हूं कि यूआईडीएआई (UIDAI) मेरे ई-केवाईसी विवरण या सफल प्रमाणीकरण पर 'हां' की प्रतिक्रिया के बाद एनएचए के साथ साझा करेगा।",
      "मैं एनडीएचई में लाभ प्राप्त करने के उद्देश्य से ऐच्छिक रूप से आधार संख्या/ वर्चुअल आईडी का उपयोग करना चुनता हूं। मुझे ज्ञात है कि आधार संख्या/ वीआईडी संख्या को छोड़कर मेरी व्यक्तिगत पहचान स्थापित करने योग्य जानकारी का उपयोग ऊपर बताए गए उद्देश्यों के लिए किया और साझा किया जा सकता है। मैं आधार अधिनियम और विनियमों और अन्य कानूनों, नियमों और विनियमों के प्रावधानों के अनुसार दी गई सहमति को किसी भी समय रद्द करने का अधिकार सुरक्षित रखता हूं।",
    ],
  },
};
