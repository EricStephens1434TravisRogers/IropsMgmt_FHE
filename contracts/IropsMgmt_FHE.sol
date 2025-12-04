// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract IropsMgmt_FHE is SepoliaConfig {
    struct EncryptedFlightData {
        euint32 aircraftType;      // Encrypted aircraft type code
        euint32 passengerCount;    // Encrypted passenger count
        euint32 crewCount;         // Encrypted crew count
        euint32 delayMinutes;      // Encrypted delay duration
    }
    
    struct RecoveryPlan {
        string airlineCode;
        string recoveryStrategy;
        uint256 timestamp;
    }

    uint256 public incidentCount;
    mapping(uint256 => EncryptedFlightData[]) public affectedFlights;
    mapping(uint256 => RecoveryPlan) public recoveryPlans;
    mapping(string => euint32) private encryptedResourceCount;
    
    event IncidentReported(uint256 indexed incidentId);
    event RecoveryRequested(uint256 indexed incidentId);
    event PlanGenerated(uint256 indexed incidentId);
    
    modifier onlyAirline(string memory airlineCode) {
        _;
    }
    
    function reportEncryptedIncident(
        euint32[] memory aircraftTypes,
        euint32[] memory passengerCounts,
        euint32[] memory crewCounts,
        euint32[] memory delayMinutes
    ) public {
        require(aircraftTypes.length == passengerCounts.length, "Invalid flight data");
        require(aircraftTypes.length == crewCounts.length, "Invalid flight data");
        require(aircraftTypes.length == delayMinutes.length, "Invalid flight data");
        
        incidentCount += 1;
        uint256 newId = incidentCount;
        
        for (uint i = 0; i < aircraftTypes.length; i++) {
            affectedFlights[newId].push(EncryptedFlightData({
                aircraftType: aircraftTypes[i],
                passengerCount: passengerCounts[i],
                crewCount: crewCounts[i],
                delayMinutes: delayMinutes[i]
            }));
        }
        
        emit IncidentReported(newId);
    }
    
    function requestRecoveryPlan(uint256 incidentId, string memory airlineCode) public onlyAirline(airlineCode) {
        EncryptedFlightData[] storage flights = affectedFlights[incidentId];
        require(flights.length > 0, "No flight data");
        
        bytes32[] memory ciphertexts = new bytes32[](flights.length * 4);
        for (uint i = 0; i < flights.length; i++) {
            ciphertexts[i*4] = FHE.toBytes32(flights[i].aircraftType);
            ciphertexts[i*4+1] = FHE.toBytes32(flights[i].passengerCount);
            ciphertexts[i*4+2] = FHE.toBytes32(flights[i].crewCount);
            ciphertexts[i*4+3] = FHE.toBytes32(flights[i].delayMinutes);
        }
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.generatePlan.selector);
        recoveryPlans[reqId] = RecoveryPlan({
            airlineCode: airlineCode,
            recoveryStrategy: "",
            timestamp: 0
        });
        
        emit RecoveryRequested(incidentId);
    }
    
    function generatePlan(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        (string memory strategy, string memory resourceType) = 
            abi.decode(cleartexts, (string, string));
        
        recoveryPlans[requestId] = RecoveryPlan({
            airlineCode: recoveryPlans[requestId].airlineCode,
            recoveryStrategy: strategy,
            timestamp: block.timestamp
        });
        
        if (FHE.isInitialized(encryptedResourceCount[resourceType]) == false) {
            encryptedResourceCount[resourceType] = FHE.asEuint32(0);
        }
        
        encryptedResourceCount[resourceType] = FHE.add(
            encryptedResourceCount[resourceType], 
            FHE.asEuint32(1)
        );
        
        emit PlanGenerated(requestId);
    }
    
    function getRecoveryPlan(uint256 planId) public view returns (
        string memory airlineCode,
        string memory recoveryStrategy,
        uint256 timestamp
    ) {
        RecoveryPlan storage plan = recoveryPlans[planId];
        return (plan.airlineCode, plan.recoveryStrategy, plan.timestamp);
    }
    
    function getEncryptedResourceCount(string memory resourceType) public view returns (euint32) {
        return encryptedResourceCount[resourceType];
    }
    
    function requestResourceCountDecryption(string memory resourceType) public {
        euint32 count = encryptedResourceCount[resourceType];
        require(FHE.isInitialized(count), "Resource type not found");
        
        bytes32[] memory ciphertexts = new bytes32[](1);
        ciphertexts[0] = FHE.toBytes32(count);
        
        FHE.requestDecryption(ciphertexts, this.decryptResourceCount.selector);
    }
    
    function decryptResourceCount(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        FHE.checkSignatures(requestId, cleartexts, proof);
        uint32 count = abi.decode(cleartexts, (uint32));
    }
    
    function calculateOptimalAllocation(euint32[] memory encryptedResourceAvailability) public pure returns (euint32) {
        require(encryptedResourceAvailability.length > 0, "No resources provided");
        
        euint32 sum = FHE.asEuint32(0);
        for (uint i = 0; i < encryptedResourceAvailability.length; i++) {
            sum = FHE.add(sum, encryptedResourceAvailability[i]);
        }
        
        return FHE.div(sum, FHE.asEuint32(encryptedResourceAvailability.length));
    }
}