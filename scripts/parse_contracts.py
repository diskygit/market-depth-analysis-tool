import xml.etree.ElementTree as ET
import json
import os

def parse_contracts(xml_path, output_json):
    contracts = []
    # Using iterparse for memory efficiency (file is 500MB+)
    context = ET.iterparse(xml_path, events=('end',))
    
    # We are interested in NIFTY and BANKNIFTY for now to keep it lean
    targets = {'NIFTY', 'BANKNIFTY', 'FINNIFTY', 'SENSEX'}
    
    count = 0
    for event, elem in context:
        if elem.tag.endswith('NSEFO'):
            data = {}
            for child in elem:
                tag = child.tag.split('}')[-1]
                data[tag] = (child.text or "").strip()
            
            symbol = data.get('Symbol', '')
            if symbol in targets:
                # We only need a few fields for the search
                refined = {
                    't': data.get('TokenNo'),
                    's': symbol,
                    'e': data.get('ExpiryDate'),
                    'st': data.get('StrikePrice'),
                    'p': data.get('Series'), # CE/PE
                    'd': data.get('SymbolDesc') or data.get('SymbolDescription')
                }
                contracts.append(refined)
                count += 1
            
            # Periodically report progress
            if count % 1000 == 0 and count > 0:
                print(f"Parsed {count} records...")
                
            # Clear element to save memory
            elem.clear()
    
    # Sort contracts by ExpiryDate
    print("Sorting contracts by expiry...")
    contracts.sort(key=lambda x: x['e'])
            
    with open(output_json, 'w') as f:
        json.dump(contracts, f)
    
    print(f"Finished. Extracted {len(contracts)} contracts to {output_json}")

if __name__ == "__main__":
    xml_file = r"D:\MTClient\MTClient\AppData\Contract\NSEFO.xml"
    out_file = r"C:\Users\EM25\Desktop\siddhu_bhaiya\src\contracts_nsefo.json"
    
    if os.path.exists(xml_file):
        parse_contracts(xml_file, out_file)
    else:
        print(f"Error: {xml_file} not found.")
